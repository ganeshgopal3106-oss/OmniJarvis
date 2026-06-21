import os
import json
import asyncio
import threading
from contextlib import asynccontextmanager
from pydantic import BaseModel
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, UploadFile, File
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse

from src.storage.database import init_db, SessionLocal
from src.scheduler.task_queue import JobScheduler, TaskStatus
from src.watchers.autonomous_watcher import start_autonomous_watcher
from src.agent.executor import AgentExecutor, metrics_tracker
from src.agent.events import get_event_bus
from src.utils.config import settings
from src.utils.logger import main_logger
from src.utils.audio import transcribe_audio_bytes, extract_voice_intent, text_to_speech_stream
from src.integrations.gmail import fetch_real_inbox, search_real_emails, get_unread_count
from src.integrations.filesystem import get_recent_files, read_file_content, summarize_scan_dirs, find_file
from shared import log_event

# Global state threads
executor = None
executor_thread = None
watcher_observer = None
cron_scheduler = None

class CreateTaskPayload(BaseModel):
    title: str
    tool_name: str
    tool_input: dict
    priority: str = "medium"

@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Manages the lifecycle of OmniJarvis backend engines.
    """
    global executor, executor_thread, watcher_observer, cron_scheduler
    
    main_logger.info("=" * 60)
    main_logger.info("OmniJarvis Autonomous Agent Starting...")
    main_logger.info("=" * 60)
    
    # 1. Database table initialization
    init_db()
    main_logger.info("✓ SQLite database engine initialized.")
    
    # Reset stuck in_progress tasks back to queued
    db = SessionLocal()
    try:
        from src.storage.models import Task
        stuck_tasks = db.query(Task).filter(Task.status == "in_progress").all()
        if stuck_tasks:
            for t in stuck_tasks:
                t.status = "queued"
            db.commit()
            main_logger.info(f"✓ Reset {len(stuck_tasks)} stuck 'in_progress' tasks back to 'queued'.")
    except Exception as e:
        main_logger.error(f"Failed to reset stuck tasks: {e}")
    finally:
        db.close()
    
    # 2. Configure Event Bus async loop
    loop = asyncio.get_running_loop()
    get_event_bus().set_loop(loop)
    
    # 3. Spawn background execution poll thread
    executor = AgentExecutor()
    executor.initialize()
    executor_thread = threading.Thread(
        target=executor.run_loop,
        kwargs={"poll_interval_sec": 1},  # Reduced to 1s for instant voice pickup
        daemon=True
    )
    executor_thread.start()
    main_logger.info("✓ Background AgentExecutor thread spawned.")
    
    # 4. Spawn watchdog autonomous file watcher thread
    db = SessionLocal()
    scheduler = JobScheduler(db)
    watcher_observer = start_autonomous_watcher(scheduler)
    main_logger.info("✓ Background file watcher thread spawned.")
    
    # 5. Initialize APScheduler scheduled task engine
    from src.scheduler.scheduled_tasks import ScheduledTasks
    cron_scheduler = ScheduledTasks(scheduler)
    # Schedule critical daily workspace scans & periodic data syncs
    cron_scheduler.add_daily_task(hour=9, minute=0, tool_name="analyze_c_code", input_data={"code": "/* Scheduled 9:00 AM Scan */", "filename": "banker.c"})
    cron_scheduler.add_interval_task(minutes=30, tool_name="trigger_n8n_data_synth", input_data={"dataset_name": "scheduled_telemetry", "num_entries": 100})
    cron_scheduler.start()
    
    db.close() # Close thread startup DB connection
    
    main_logger.info("=" * 60)
    main_logger.info("OmniJarvis Core backend services online.")
    main_logger.info("=" * 60)
    
    yield
    
    # ============ SHUTDOWN SEQUENCE ============
    main_logger.info("Shutting down OmniJarvis backend...")
    
    # Stop File watcher
    if watcher_observer:
        watcher_observer.stop()
        watcher_observer.join(timeout=5)
        main_logger.info("✓ File watcher observer terminated.")
        
    # Stop APScheduler
    if cron_scheduler:
        cron_scheduler.shutdown()
        main_logger.info("✓ APScheduler cron worker terminated.")
        
    # Stop Executor Polling
    if executor:
        executor.shutdown()
        
    # Wait for execution threads to join
    if executor_thread:
        executor_thread.join(timeout=5)
        main_logger.info("✓ AgentExecutor loop successfully exited.")
        
    main_logger.info("OmniJarvis shutdown sequence completed.")

# Initialize FastAPI
app = FastAPI(lifespan=lifespan)

# Mount static folder
static_dir = os.path.join(os.path.dirname(__file__), "static")
os.makedirs(static_dir, exist_ok=True)
app.mount("/static", StaticFiles(directory=static_dir), name="static")

@app.get("/")
async def get_dashboard():
    """Serves the main Cockpit dashboard interface."""
    index_path = os.path.join(static_dir, "index.html")
    if os.path.exists(index_path):
        return FileResponse(index_path)
    return {"message": "OmniJarvis backend is online. Please verify static/index.html location."}

@app.get("/chat")
async def get_chat():
    """Serves the standalone Jarvis conversational chat interface."""
    chat_path = os.path.join(static_dir, "chat.html")
    if os.path.exists(chat_path):
        return FileResponse(chat_path)
    return {"message": "Chat interface not found. Please verify static/chat.html location."}

# ============ REST API ENDPOINTS ============

class VoiceCommandPayload(BaseModel):
    text: str

@app.post("/api/voice-command")
async def voice_command(payload: VoiceCommandPayload):
    """Processes a text voice command, extracts intent, and schedules a critical task."""
    try:
        text = payload.text.strip()
        if not text:
            return JSONResponse(status_code=400, content={"error": "Voice text is empty."})
            
        intent = extract_voice_intent(text)
        
        db = SessionLocal()
        scheduler = JobScheduler(db)
        task_id = scheduler.add_task(
            title=intent["title"],
            tool_name=intent["tool"],
            tool_input=intent["input"],
            priority="critical",  # Voice commands run with critical priority
            created_by="voice"
        )
        db.close()
        
        return {
            "transcript": text,
            "task_id": task_id,
            "tool": intent["tool"],
            "spoken_confirmation": f"Voice command received: {intent['title']}. Task queued."
        }
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": f"Voice command processing failed: {str(e)}"})

@app.post("/api/transcribe")
async def transcribe(file: UploadFile = File(...)):
    """Transcribes an uploaded audio blob and queues the parsed task."""
    try:
        content = await file.read()
        transcription = transcribe_audio_bytes(content, filename=file.filename)
        
        # Check if transcription failed or is empty
        if not transcription or transcription.startswith("Error:"):
            return JSONResponse(status_code=500, content={"error": transcription})
            
        # Parse voice intent
        intent = extract_voice_intent(transcription)
        
        # Queue task
        db = SessionLocal()
        scheduler = JobScheduler(db)
        task_id = scheduler.add_task(
            title=intent["title"],
            tool_name=intent["tool"],
            tool_input=intent["input"],
            priority="critical",  # Voice commands run with critical priority
            created_by="voice"
        )
        db.close()
        
        return {
            "transcript": transcription,
            "task_id": task_id,
            "tool": intent["tool"],
            "spoken_confirmation": f"Voice command received: {intent['title']}. Task queued in database."
        }
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": f"Transcription pipeline failed: {str(e)}"})

@app.get("/api/synthesize")
async def synthesize(text: str):
    """Generates an MP3 audio stream for direct browser playback."""
    try:
        audio_fp = text_to_speech_stream(text)
        return StreamingResponse(audio_fp, media_type="audio/mpeg")
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": f"Speech synthesis failed: {str(e)}"})

@app.post("/api/tasks")
async def create_task(payload: CreateTaskPayload):
    """API endpoint to manually queue a task in SQLite."""
    db = SessionLocal()
    scheduler = JobScheduler(db)
    try:
        task_id = scheduler.add_task(
            title=payload.title,
            tool_name=payload.tool_name,
            tool_input=payload.tool_input,
            priority=payload.priority,
            created_by="api"
        )
        return {
            "task_id": task_id,
            "status": "queued",
            "message": f"Task queued successfully: {payload.title}"
        }
    finally:
        db.close()

@app.get("/api/tasks")
async def get_tasks():
    """Retrieve the 10 most recent tasks from SQLite."""
    from src.storage.models import Task
    db = SessionLocal()
    try:
        tasks = db.query(Task).order_by(Task.created_at.desc()).limit(10).all()
        return [
            {
                "id": t.id,
                "title": t.title,
                "status": t.status,
                "priority": t.priority,
                "assigned_tool": t.assigned_tool,
                "created_at": t.created_at.isoformat() if t.created_at else None,
                "completed_at": t.completed_at.isoformat() if t.completed_at else None,
                "result": t.tool_output.get("result", "") if (t.tool_output and isinstance(t.tool_output, dict)) else ""
            }
            for t in tasks
        ]
    finally:
        db.close()

@app.get("/api/inbox")
async def get_inbox():
    """Retrieve recent emails. Uses real Gmail if configured, otherwise mock data."""
    try:
        # Try real Gmail IMAP first
        real_emails = fetch_real_inbox(max_emails=10)
        if real_emails is not None:
            return {"emails": real_emails, "source": "gmail"}

        # Fallback: mock data (when Gmail credentials not set in .env)
        return {
            "source": "mock",
            "emails": [
                {"sender": "Priya Sharma",     "subject": "TVS Jupiter data schema updates",          "time": "10:15 AM"},
                {"sender": "Jira Notification", "subject": "[JIRA] (OMNI-204) Database deadlocks crash", "time": "11:20 AM"},
                {"sender": "GitHub Alerts",     "subject": "Security advisory for dependencies",        "time": "Yesterday"},
                {"sender": "Sarvesh R",         "subject": "Bankers algorithm code draft verification",  "time": "2 days ago"},
                {"sender": "Tech Support",      "subject": "NVIDIA NGC developer tokens access",        "time": "3 days ago"},
            ]
        }
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})

@app.get("/api/inbox/unread")
async def get_unread_count_endpoint():
    """Returns count of unread Gmail messages. -1 if Gmail not configured."""
    count = get_unread_count()
    return {"unread_count": count, "configured": count >= 0}

@app.get("/api/calendar")
async def get_calendar():
    """Retrieve upcoming calendar meetings."""
    try:
        return {
            "meetings": [
                {"title": "OmniJarvis Task Sync & Standup", "time": "Today, 2:00 PM", "platform": "Google Meet"},
                {"title": "Deadlock analysis code review (Sarvesh/Priya)", "time": "Today, 4:00 PM", "platform": "Teams"},
                {"title": "NVIDIA Riva audio streaming setup debug", "time": "Tomorrow, 10:30 AM", "platform": "Google Meet"},
                {"title": "Pandas Data Synthesis validation walkthrough", "time": "Wednesday, 3:00 PM", "platform": "Slack Huddle"}
            ]
        }
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})

@app.get("/api/queue")
async def get_queue():
    """Get current queue stats and the next scheduled task details."""
    db = SessionLocal()
    scheduler = JobScheduler(db)
    try:
        stats = scheduler.get_stats()
        next_task = scheduler.get_next_task()
        return {
            "stats": stats,
            "next_task": {
                "id": next_task.id,
                "title": next_task.title,
                "priority": next_task.priority,
                "assigned_tool": next_task.assigned_tool
            } if next_task else None
        }
    finally:
        db.close()

@app.get("/api/health")
async def health():
    """Verify backend thread states and database queue counts."""
    db = SessionLocal()
    scheduler = JobScheduler(db)
    try:
        stats = scheduler.get_stats()
        return {
            "status": "healthy",
            "executor_running": executor_thread is not None and executor_thread.is_alive(),
            "watcher_running": watcher_observer is not None and watcher_observer.is_alive(),
            "queue_counts": stats
        }
    finally:
        db.close()

@app.get("/api/metrics")
async def get_metrics():
    """Retrieve runtime performance statistics and durations."""
    db = SessionLocal()
    try:
        stats = metrics_tracker.get_metrics(db)
        return stats
    finally:
        db.close()

@app.get("/api/workspace")
async def list_workspace_files():
    """Lists C/Python/Markdown files in the Jarvis workspace directory."""
    workspace_path = str(settings.workspace_dir)
    if not os.path.exists(workspace_path):
        return []
    files = []
    for f in os.listdir(workspace_path):
        fp = os.path.join(workspace_path, f)
        if os.path.isfile(fp):
            files.append({
                "name": f,
                "size": os.path.getsize(fp),
                "modified": os.path.getmtime(fp),
                "extension": os.path.splitext(f)[1]
            })
    files.sort(key=lambda x: x["modified"], reverse=True)
    return files


@app.get("/api/files")
async def list_user_files(folder: str = "all", ext: str = ""):
    """
    List files from Desktop, Downloads, and Documents.
    Optional query params:
      - folder: 'Desktop' | 'Downloads' | 'Documents' | 'all'
      - ext:    filter by extension e.g. '.pdf'
    """
    try:
        ext_filter = {ext.lower()} if ext else None
        files = get_recent_files(n=50)
        if folder != "all":
            files = [f for f in files if f["folder"].lower() == folder.lower()]
        if ext_filter:
            files = [f for f in files if f["extension"] in ext_filter]
        return {
            "files": files,
            "total": len(files),
            "scan_dirs": summarize_scan_dirs()
        }
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})


@app.get("/api/files/read")
async def read_user_file(path: str):
    """
    Read the text content of a local file (Desktop/Downloads/Documents only).
    Used by Jarvis to analyze documents and code files.
    """
    if not path:
        return JSONResponse(status_code=400, content={"error": "path parameter required"})
    content = read_file_content(path)
    if content is None:
        return JSONResponse(
            status_code=403,
            content={"error": "File not readable or outside authorized directories."}
        )
    return {"path": path, "content": content, "length": len(content)}


@app.get("/api/files/find")
async def find_user_file(name: str):
    """Find a file by name across Desktop, Downloads, Documents."""
    if not name:
        return JSONResponse(status_code=400, content={"error": "name parameter required"})
    result = find_file(name)
    if result is None:
        return JSONResponse(status_code=404, content={"error": f"File '{name}' not found."})
    return result

@app.post("/api/write-c-file")
async def write_c_file(payload: dict):
    """Simulate file writes for local Bankers or Deadlock presets."""
    filename = payload.get("filename")
    code = payload.get("code")
    if not filename or not (filename.endswith(".c") or filename.endswith(".py") or filename.endswith(".md")):
        return JSONResponse(status_code=400, content={"error": "Invalid format extension. Only .c, .py, or .md are allowed."})
    
    workspace_path = str(settings.workspace_dir)
    file_path = os.path.join(workspace_path, filename)
    
    try:
        with open(file_path, "w", encoding="utf-8") as f:
            f.write(code)
        return {"status": "success", "file": filename}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": f"Write failed: {str(e)}"})

# ============ WEBSOCKET ENDPOINT ============

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    
    event_bus = get_event_bus()
    event_queue = event_bus.subscribe()
    
    await websocket.send_text(json.dumps({
        "node": "System",
        "status": "success",
        "message": "Connected to OmniJarvis Autonomous Broker."
    }))
    
    async def socket_transmitter():
        """Forwards EventBus log updates to active websocket frontends."""
        try:
            while True:
                event = await event_queue.get()
                etype = event.get("type")
                data = event.get("data", {})
                error = event.get("error")
                
                payload = {}
                if etype == "log":
                    payload = {
                        "node": data.get("node", "System"),
                        "status": data.get("status", "success"),
                        "message": data.get("message", "")
                    }
                    if "screenshot" in data:
                        payload["screenshot"] = data["screenshot"]

                elif etype == "task_running":
                    payload = {
                        "node": data.get("tool", "System"),
                        "status": "active",
                        "message": f"Task ID={data.get('task_id')} began execution."
                    }
                elif etype == "task_completed":
                    result = data.get("output", {}).get("result", "")
                    payload = {
                        "node": data.get("tool", "System"),
                        "status": "success",
                        "message": f"Task ID={data.get('task_id')} completed.\n\n*Analysis Output*:\n{result}"
                    }
                elif etype == "task_failed":
                    payload = {
                        "node": data.get("tool", "System"),
                        "status": "failure",
                        "message": f"Task ID={data.get('task_id')} failed.\nError: {error}"
                    }
                
                if payload:
                    await websocket.send_text(json.dumps(payload))
                    
                event_queue.task_done()
        except asyncio.CancelledError:
            pass
        except Exception as e:
            main_logger.error(f"WebSocket sender exception: {str(e)}")

    transmitter_task = asyncio.create_task(socket_transmitter())
    
    try:
        while True:
            # Handle incoming WebSocket signals from UI
            data_str = await websocket.receive_text()
            data = json.loads(data_str)
            action = data.get("action")
            
            db = SessionLocal()
            scheduler = JobScheduler(db)
            
            if action == "chat":
                prompt = data.get("prompt")
                scheduler.add_task(
                    title=f"Chat Command: {prompt[:30]}...",
                    tool_name="chat_query",
                    tool_input={"query": prompt},
                    priority="high",
                    created_by="api"
                )
            elif action == "meeting":
                transcript = data.get("transcript")
                scheduler.add_task(
                    title="Ingested Meeting Transcript Analysis",
                    tool_name="trigger_meeting_analyzer",
                    tool_input={"transcript": transcript},
                    priority="high",
                    created_by="api"
                )
            elif action == "vision":
                scheduler.add_task(
                    title="Screen Vision Check",
                    tool_name="capture_and_analyze_screen",
                    tool_input={"prompt": "Analyze the screen for any active applications, issues, or details."},
                    priority="critical",
                    created_by="api"
                )

            db.close()
            
    except WebSocketDisconnect:
        pass
    except Exception as e:
        main_logger.error(f"WebSocket client error: {str(e)}")
    finally:
        transmitter_task.cancel()
        event_bus.unsubscribe(event_queue)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "main:app",
        host=settings.api_host,
        port=settings.api_port,
        reload=False
    )
