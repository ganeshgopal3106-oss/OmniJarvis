import os
import time
import asyncio
from watchdog.observers import Observer
from watchdog.events import FileSystemEventHandler
from generator import generate_ghost_write
from shared import log_event, event_queue

class WorkspaceHandler(FileSystemEventHandler):
    def __init__(self, loop: asyncio.AbstractEventLoop):
        super().__init__()
        self.loop = loop
        # Store processed files to prevent duplicate execution (editors sometimes fire multiple events)
        self.processed_files = {}

    def on_created(self, event):
        if event.is_directory:
            return
        
        # We watch for C code files
        if event.src_path.endswith('.c'):
            file_path = event.src_path
            current_time = time.time()
            
            # Prevent double-triggering within 1 second for the same file
            if file_path in self.processed_files and (current_time - self.processed_files[file_path] < 1.0):
                return
            self.processed_files[file_path] = current_time
            
            # Schedule file processing on the main event loop
            asyncio.run_coroutine_threadsafe(
                self.process_c_file(file_path),
                self.loop
            )

    async def process_c_file(self, file_path: str):
        # Give the file writer a brief moment to finish writing to disk
        await asyncio.sleep(0.5)
        
        base_name = os.path.basename(file_path)
        try:
            with open(file_path, "r", encoding="utf-8") as f:
                code_content = f.read()
                
            if not code_content.strip():
                # Ignore empty files that are created initially
                return
                
            await log_event("Watcher", "success", f"Workspace watcher detected C program: {base_name}")
            
            # Trigger Ghost-Writer
            await generate_ghost_write(file_path, code_content, event_queue)
            
        except Exception as e:
            await log_event("Watcher", "failure", f"Error reading C file {base_name}: {str(e)}")

def start_watcher(path: str, loop: asyncio.AbstractEventLoop) -> Observer:
    """
    Initializes and starts the watchdog observer thread.
    Returns the observer object so it can be shut down via lifespan context manager.
    """
    os.makedirs(path, exist_ok=True)
    event_handler = WorkspaceHandler(loop)
    observer = Observer()
    observer.schedule(event_handler, path, recursive=False)
    observer.start()
    return observer
