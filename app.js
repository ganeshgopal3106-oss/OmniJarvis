// App Controller for OmniJarvis Cockpit - Autonomous & Voice Enabled

document.addEventListener("DOMContentLoaded", () => {
    // ----------------------------------------------------
    // 1. WebSocket Setup
    // ----------------------------------------------------
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    let ws;
    
    const wsStatusText = document.getElementById("ws-status-text");
    const wsStatusDot = document.getElementById("ws-status-dot");
    const logsContainer = document.getElementById("console-logs");
    
    function connectWS() {
        ws = new WebSocket(wsUrl);
        
        ws.onopen = () => {
            wsStatusText.innerText = "CONNECTED";
            wsStatusText.className = "status-val text-glow";
            wsStatusDot.className = "status-dot green";
            addLogEntry("System", "success", "Establishment of WebSocket telemetry connection successful.");
            refreshTaskQueue();
        };
        
        ws.onclose = () => {
            wsStatusText.innerText = "OFFLINE";
            wsStatusText.className = "status-val";
            wsStatusDot.className = "status-dot offline";
            addLogEntry("System", "failure", "WebSocket telemetry link severed. Retrying in 3s...");
            setTimeout(connectWS, 3000);
        };
        
        ws.onerror = (err) => {
            console.error("WS error:", err);
        };
        
        ws.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                handleLogEvent(data);
                
                // If it is a real agent event, refresh the task queue list
                if (data.node !== "System" && data.node !== "Workspace Explorer") {
                    refreshTaskQueue();
                }
                
                // Speak task outcomes aloud if Voice TTS is enabled
                if (data.status === "success" && data.message.includes("completed")) {
                    const toggleTts = document.getElementById("toggle-tts");
                    if (toggleTts && toggleTts.checked) {
                        let speakMsg = `Task completed successfully by ${data.node}.`;
                        const analysisSplit = data.message.split("*Analysis Output*:\n");
                        if (analysisSplit.length > 1) {
                            speakMsg = analysisSplit[1].trim();
                        }
                        speakText(speakMsg);
                    }
                }
            } catch (e) {
                console.error("Error parsing WS message:", e);
            }
        };
    }
    
    connectWS();

    // ----------------------------------------------------
    // 2. Node Graph Canvas Rendering
    // ----------------------------------------------------
    const canvas = document.getElementById("node-graph-canvas");
    const ctx = canvas.getContext("2d");
    
    // Node DOM elements for lookup
    const nodes = {
        "Watcher": document.getElementById("node-watcher"),
        "Vision Hotkey": document.getElementById("node-hotkey"),
        "Meeting Bot": document.getElementById("node-meeting"),
        "LangGraph": document.getElementById("node-langgraph"),
        "NVIDIA NIM": document.getElementById("node-langgraph"), 
        "Slack": document.getElementById("node-slack"),
        "Jira": document.getElementById("node-jira"),
        "Data Synth": document.getElementById("node-datasynth"),
        "Workspace Drop": document.getElementById("node-drop"),
        "Workspace Watcher": document.getElementById("node-watcher"),
        "Watcher Node": document.getElementById("node-watcher"),
        "Workspace": document.getElementById("node-watcher"),
        "Ghost-Writer": document.getElementById("node-watcher"),
        "analyze_c_code": document.getElementById("node-langgraph"),
        "trigger_n8n_slack_webhook": document.getElementById("node-slack"),
        "trigger_n8n_jira_webhook": document.getElementById("node-jira"),
        "trigger_n8n_data_synth": document.getElementById("node-datasynth"),
        "trigger_meeting_analyzer": document.getElementById("node-meeting")
    };
    
    // Set canvas sizes
    function resizeCanvas() {
        const rect = canvas.parentElement.getBoundingClientRect();
        canvas.width = rect.width;
        canvas.height = rect.height;
    }
    
    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);
    
    // Flow line animations setup
    let offset = 0;
    function animateLines() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        offset -= 0.5;
        
        // Define paths connecting the nodes (based on percentage coordinates mapped to pixel values)
        const connections = [
            // Triggers -> Brain
            { from: "Watcher", to: "LangGraph" },
            { from: "Vision Hotkey", to: "LangGraph" },
            { from: "Meeting Bot", to: "LangGraph" },
            // Brain -> Outputs
            { from: "LangGraph", to: "Slack" },
            { from: "LangGraph", to: "Jira" },
            { from: "LangGraph", to: "Data Synth" },
            { from: "LangGraph", to: "Workspace Drop" }
        ];
        
        connections.forEach(conn => {
            const fromNode = nodes[conn.from];
            const toNode = nodes[conn.to];
            
            if (fromNode && toNode) {
                const fromRect = fromNode.getBoundingClientRect();
                const toRect = toNode.getBoundingClientRect();
                const canvasRect = canvas.getBoundingClientRect();
                
                const x1 = fromRect.left - canvasRect.left + fromRect.width / 2;
                const y1 = fromRect.top - canvasRect.top + fromRect.height / 2;
                const x2 = toRect.left - canvasRect.left + toRect.width / 2;
                const y2 = toRect.top - canvasRect.top + toRect.height / 2;
                
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                
                const cpX1 = x1 + (x2 - x1) * 0.4;
                const cpY1 = y1;
                const cpX2 = x1 + (x2 - x1) * 0.6;
                const cpY2 = y2;
                
                ctx.bezierCurveTo(cpX1, cpY1, cpX2, cpY2, x2, y2);
                
                const isFromActive = fromNode.classList.contains("active") || fromNode.classList.contains("success-flash");
                const isToActive = toNode.classList.contains("active") || toNode.classList.contains("success-flash");
                
                if (isFromActive && isToActive) {
                    ctx.strokeStyle = "#ff2e2e";
                    ctx.lineWidth = 3;
                    ctx.shadowColor = "rgba(255, 46, 46, 0.7)";
                    ctx.shadowBlur = 10;
                } else {
                    ctx.strokeStyle = "rgba(220, 20, 60, 0.15)";
                    ctx.lineWidth = 1.5;
                    ctx.shadowBlur = 0;
                }
                
                ctx.stroke();
                
                if (isFromActive && isToActive) {
                    ctx.save();
                    ctx.setLineDash([8, 18]);
                    ctx.lineDashOffset = offset * 2;
                    ctx.strokeStyle = "#ffffff";
                    ctx.lineWidth = 3;
                    ctx.shadowColor = "#ff2e2e";
                    ctx.shadowBlur = 8;
                    ctx.beginPath();
                    ctx.moveTo(x1, y1);
                    ctx.bezierCurveTo(cpX1, cpY1, cpX2, cpY2, x2, y2);
                    ctx.stroke();
                    ctx.restore();
                }
            }
        });
        
        requestAnimationFrame(animateLines);
    }
    
    setTimeout(animateLines, 500);

    // ----------------------------------------------------
    // 3. System Event Log Handlers
    // ----------------------------------------------------
    function handleLogEvent(event) {
        const { node, status, message } = event;
        
        addLogEntry(node, status, message);
        triggerNodePulse(node, status);
        
        if (node === "Vision Hotkey" && event.screenshot) {
            updateVisorImage(event.screenshot);
        }
        
        refreshWorkspaceFiles();
    }
    
    function addLogEntry(node, status, message) {
        const entry = document.createElement("div");
        entry.className = `log-entry ${status || ""}`;
        
        const timestamp = new Date().toLocaleTimeString();
        
        // Handle node naming mappings for visual classes
        const nodeClass = node.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-]/g, '');
        
        entry.innerHTML = `
            <div class="log-meta">
                <span class="log-node node-${nodeClass}">${node.toUpperCase()}</span>
                <span>${timestamp}</span>
            </div>
            <div class="log-message">${formatMarkdownSnippet(message)}</div>
        `;
        
        logsContainer.appendChild(entry);
        logsContainer.scrollTop = logsContainer.scrollHeight;
    }
    
    function triggerNodePulse(nodeName, status) {
        const domNode = nodes[nodeName];
        if (domNode) {
            if (status === "active") {
                domNode.classList.add("active");
                domNode.classList.remove("success-flash");
            } else if (status === "success") {
                domNode.classList.remove("active");
                domNode.classList.add("success-flash");
                setTimeout(() => {
                    domNode.classList.remove("success-flash");
                }, 2000);
            } else if (status === "failure") {
                domNode.classList.remove("active");
                domNode.classList.remove("success-flash");
            }
        }
    }
    
    function formatMarkdownSnippet(text) {
        if (!text) return "";
        let formatted = text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
            
        formatted = formatted
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em>$1</em>')
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/&gt;\s\[!(NOTE|IMPORTANT|WARNING)\]/g, '<span class="badge red-glowing">$1</span>')
            .replace(/\n/g, "<br>");
        return formatted;
    }

    // ----------------------------------------------------
    // 4. Middle Panels Actions & Tabs
    // ----------------------------------------------------
    const tabs = document.querySelectorAll(".tab-btn");
    const contents = document.querySelectorAll(".tab-content");
    
    tabs.forEach(tab => {
        tab.addEventListener("click", () => {
            tabs.forEach(t => t.classList.remove("active"));
            contents.forEach(c => c.classList.remove("active"));
            
            tab.classList.add("active");
            document.getElementById(tab.dataset.tab).classList.add("active");
            
            if (tab.dataset.tab === "tab-audio") {
                initAudioWaveform();
            }
        });
    });
    
    const btnVision = document.getElementById("btn-trigger-vision");
    btnVision.addEventListener("click", () => {
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ action: "vision" }));
        } else {
            alert("Sockets connection offline.");
        }
    });
    
    function updateVisorImage(src) {
        const visorMedia = document.getElementById("visor-media");
        if (src === "MOCK") {
            visorMedia.innerHTML = `
                <div style="width:100%; height:100%; position:relative; background:#1e1e1e; font-family:var(--font-mono); color:#d4d4d4; font-size:0.65rem; padding:10px; overflow:hidden;">
                    <div style="border-bottom:1px solid #333; padding-bottom:4px; margin-bottom:6px; display:flex; justify-content:space-between; color:#858585;">
                        <span>main.py - editor</span>
                        <span>[DEBUGGING MODE]</span>
                    </div>
                    <span style="color:#6a9955;"># OmniJarvis telemetry layout debug</span><br>
                    <span style="color:#569cd6;">class</span> <span style="color:#4ec9b0;">GridCanvas</span>:<br>
                    &nbsp;&nbsp;&nbsp;&nbsp;<span style="color:#569cd6;">def</span> <span style="color:#dcdcaa;">render</span>(self, flow):<br>
                    &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;self.offset = <span style="color:#b5cea8;">offset</span><br>
                    &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span style="color:#c586c0;">return</span> <span style="color:#ce9178;">"active_grid"</span><br>
                    <br>
                    <div style="border-top:1px solid #f44; color:#f44; background:rgba(255,0,0,0.1); padding:4px; margin-top:15px; border-radius:3px;">
                        <strong>SYSTEM OVERFLOW EXCEPTION:</strong> Grid layout bounds exceeded inside .node-graph canvas stack. Check CSS margin alignments.
                    </div>
                </div>
            `;
        } else {
            visorMedia.innerHTML = `<img src="${src}" alt="Workspace screen debug telemetry">`;
        }
    }

    const btnMeeting = document.getElementById("btn-mock-meeting");
    const transcriptText = document.getElementById("transcript-text");
    btnMeeting.addEventListener("click", () => {
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
                action: "meeting",
                transcript: transcriptText.innerText
            }));
        }
    });

    // ----------------------------------------------------
    // 5. Audio MediaRecorder & Web Audio Waveform Analyser
    // ----------------------------------------------------
    const micBtn = document.getElementById("btn-toggle-mic");
    const audioStatusText = document.querySelector(".audio-status");
    const toggleTtsCheckbox = document.getElementById("toggle-tts");
    
    let audioCanvas, audioCtx, audioAnimId, analyser, dataArray;
    let micActive = false;
    let micStream = null;
    let audioSource = null;
    let isSpeaking = false; // Tracks if TTS playback is active
    let mediaRecorder = null;
    let audioChunks = [];

    async function startRecording() {
        try {
            micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            
            // Set up Web Audio visualizer
            try {
                const AudioContextClass = window.AudioContext || window.webkitAudioContext;
                audioCtx = new AudioContextClass();
                analyser = audioCtx.createAnalyser();
                analyser.fftSize = 256;
                audioSource = audioCtx.createMediaStreamSource(micStream);
                audioSource.connect(analyser);
                
                const bufferLength = analyser.frequencyBinCount;
                dataArray = new Uint8Array(bufferLength);
            } catch (err) {
                console.warn("Could not start Web Audio analyser for waveform:", err);
            }

            audioChunks = [];
            let mimeType = 'audio/webm';
            if (MediaRecorder.isTypeSupported('audio/webm')) {
                mimeType = 'audio/webm';
            } else if (MediaRecorder.isTypeSupported('audio/ogg')) {
                mimeType = 'audio/ogg';
            } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
                mimeType = 'audio/mp4';
            } else if (MediaRecorder.isTypeSupported('audio/wav')) {
                mimeType = 'audio/wav';
            }

            mediaRecorder = new MediaRecorder(micStream, { mimeType });
            
            mediaRecorder.ondataavailable = (event) => {
                if (event.data && event.data.size > 0) {
                    audioChunks.push(event.data);
                }
            };

            mediaRecorder.onstop = async () => {
                const audioBlob = new Blob(audioChunks, { type: mimeType });
                const extension = mimeType.split('/')[1].split(';')[0];
                const filename = `voice_command.${extension}`;

                audioStatusText.innerText = "TRANSCRIBING... (Invoking STT NIM)";
                addLogEntry("STT Server", "success", "Audio recording completed. Sending payload to backend transcription NIM...");

                const formData = new FormData();
                formData.append("file", audioBlob, filename);

                try {
                    const response = await fetch("/api/transcribe", {
                        method: "POST",
                        body: formData
                    });
                    
                    const data = await response.json();
                    
                    if (response.ok && data.transcript) {
                        addLogEntry("STT Server", "success", `Transcribed: "${data.transcript}"`);
                        addLogEntry("SQLite Queue", "success", `Created critical job: "${data.spoken_confirmation}"`);
                        audioStatusText.innerText = `Recognized: "${data.transcript}"`;
                        
                        if (toggleTtsCheckbox && toggleTtsCheckbox.checked) {
                            speakText(data.spoken_confirmation);
                        }
                    } else {
                        const errorMsg = data.error || "Unknown STT error";
                        addLogEntry("Jarvis Agent", "failure", `Voice command failed: ${errorMsg}`);
                        audioStatusText.innerText = "Command failed";
                    }
                } catch (err) {
                    console.error("Transcribe request error:", err);
                    addLogEntry("Jarvis Agent", "failure", `Connection failed: ${err.message}`);
                    audioStatusText.innerText = "Connection failed";
                }

                // Stop mic stream & close audioCtx
                if (micStream) {
                    micStream.getTracks().forEach(track => track.stop());
                    micStream = null;
                }
                if (audioCtx && audioCtx.state !== "closed") {
                    audioCtx.close();
                    audioCtx = null;
                }
                micActive = false;
                micBtn.classList.remove("active");
            };

            mediaRecorder.start();
            micActive = true;
            micBtn.classList.add("active");
            audioStatusText.innerText = "LISTENING... (Click mic again to submit)";
            addLogEntry("System Voice", "active", "Speech recording started. Speak into your microphone and click stop when done.");
            
            initAudioWaveform();
        } catch (err) {
            console.error("Error accessing microphone:", err);
            alert("Error accessing microphone: " + err.message);
        }
    }

    function stopRecording() {
        if (mediaRecorder && mediaRecorder.state !== "inactive") {
            mediaRecorder.stop();
        }
    }

    micBtn.addEventListener("click", () => {
        if (micActive) {
            stopRecording();
        } else {
            // Stop any ongoing speech first
            if (window.speechSynthesis) {
                window.speechSynthesis.cancel();
            }
            startRecording();
        }
    });
    
    function initAudioWaveform() {
        audioCanvas = document.getElementById("audio-waveform");
        if (!audioCanvas) return;
        const canvasCtx = audioCanvas.getContext("2d");
        
        const parent = audioCanvas.parentElement;
        audioCanvas.width = parent.clientWidth;
        audioCanvas.height = parent.clientHeight;
        
        let angle = 0;
        
        function drawWave() {
            if (!audioCanvas) return;
            canvasCtx.fillStyle = "rgba(0, 0, 0, 0.25)";
            canvasCtx.fillRect(0, 0, audioCanvas.width, audioCanvas.height);
            
            canvasCtx.beginPath();
            canvasCtx.lineWidth = 2.5;
            
            if (micActive) {
                canvasCtx.strokeStyle = "#ff2e2e";
                canvasCtx.shadowColor = "rgba(255, 46, 46, 0.6)";
                canvasCtx.shadowBlur = 8;
            } else if (isSpeaking) {
                canvasCtx.strokeStyle = "#d4af37"; // Golden Readback
                canvasCtx.shadowColor = "rgba(212, 175, 55, 0.6)";
                canvasCtx.shadowBlur = 8;
            } else {
                canvasCtx.strokeStyle = "rgba(220, 20, 60, 0.2)";
                canvasCtx.shadowBlur = 0;
            }
            
            if (micActive && analyser && dataArray) {
                analyser.getByteFrequencyData(dataArray);
                const sliceWidth = audioCanvas.width / dataArray.length;
                let x = 0;
                
                canvasCtx.moveTo(0, audioCanvas.height / 2);
                for (let i = 0; i < dataArray.length; i++) {
                    const v = dataArray[i] / 128.0;
                    const y = (v * audioCanvas.height) / 2;
                    canvasCtx.lineTo(x, y);
                    x += sliceWidth;
                }
                canvasCtx.lineTo(audioCanvas.width, audioCanvas.height / 2);
            } else {
                const amp = isSpeaking ? 25 : 2;
                const speed = isSpeaking ? 0.08 : 0.015;
                for (let x = 0; x < audioCanvas.width; x++) {
                    const y = audioCanvas.height / 2 + Math.sin(x * 0.012 + angle) * Math.cos(x * 0.005 + angle) * amp;
                    if (x === 0) {
                        canvasCtx.moveTo(x, y);
                    } else {
                        canvasCtx.lineTo(x, y);
                    }
                }
                angle += speed;
            }
            
            canvasCtx.stroke();
            audioAnimId = requestAnimationFrame(drawWave);
        }
        
        if (audioAnimId) cancelAnimationFrame(audioAnimId);
        drawWave();
    }
    
    function speakText(text) {
        if (!toggleTtsCheckbox || !toggleTtsCheckbox.checked) return;
        
        isSpeaking = true;
        initAudioWaveform();
        
        const encoded = encodeURIComponent(text);
        const audio = new Audio(`/api/synthesize?text=${encoded}`);
        
        audio.onended = () => {
            isSpeaking = false;
        };
        audio.onerror = () => {
            isSpeaking = false;
        };
        audio.play().catch(err => {
            console.error("Audio playback error:", err);
            isSpeaking = false;
        });
    }

    // ----------------------------------------------------
    // 6. Interactive Chat & Code Presets Injector
    // ----------------------------------------------------
    const chatInput = document.getElementById("chat-input");
    const sendChatBtn = document.getElementById("btn-send-chat");
    const clearLogsBtn = document.getElementById("btn-clear-logs");
    
    sendChatBtn.addEventListener("click", sendChatMessage);
    chatInput.addEventListener("keypress", (e) => {
        if (e.key === "Enter") {
            sendChatMessage();
        }
    });
    
    clearLogsBtn.addEventListener("click", () => {
        logsContainer.innerHTML = "";
        addLogEntry("System", "success", "Console logs cleared.");
    });
    
    function sendChatMessage() {
        const text = chatInput.value.trim();
        if (!text) return;
        
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
                action: "chat",
                prompt: text
            }));
            chatInput.value = "";
        } else {
            alert("WS connection offline.");
        }
    }
    
    // Code injection presets removed

    // ----------------------------------------------------
    // 7. Manual SQL Task Queue Ingestion
    // ----------------------------------------------------
    const btnToggleForm = document.getElementById("btn-toggle-injector-form");
    const formBody = document.getElementById("injector-form-body");
    const btnSubmitTask = document.getElementById("btn-submit-task");

    if (btnToggleForm && formBody) {
        btnToggleForm.addEventListener("click", () => {
            if (formBody.style.display === "none" || formBody.style.display === "") {
                formBody.style.display = "flex";
                btnToggleForm.innerHTML = '<i class="fa-solid fa-chevron-up"></i> Collapse';
            } else {
                formBody.style.display = "none";
                btnToggleForm.innerHTML = '<i class="fa-solid fa-chevron-down"></i> Expand';
            }
        });
    }

    if (btnSubmitTask) {
        btnSubmitTask.addEventListener("click", () => {
            const title = document.getElementById("task-title").value.trim();
            const toolName = document.getElementById("task-tool").value;
            const priority = document.getElementById("task-priority").value;
            const argsText = document.getElementById("task-args").value.trim();

            if (!title) {
                alert("Please input a Task Title.");
                return;
            }

            let toolInput = {};
            if (argsText) {
                try {
                    toolInput = JSON.parse(argsText);
                } catch (e) {
                    alert("Invalid JSON argument format: " + e.message);
                    return;
                }
            } else {
                if (toolName === "analyze_c_code") {
                    toolInput = { "code": "/* Code segment */", "filename": "manual.c" };
                } else if (toolName === "trigger_n8n_slack_webhook") {
                    toolInput = { "channel": "general", "message": "Manual alert payload." };
                } else if (toolName === "trigger_n8n_jira_webhook") {
                    toolInput = { "project": "OMNI", "summary": "Manual Issue Summary", "description": "Manual task details." };
                } else if (toolName === "trigger_n8n_data_synth") {
                    toolInput = { "dataset_name": "manual_telemetry", "num_entries": 100 };
                } else if (toolName === "trigger_meeting_analyzer") {
                    toolInput = { "transcript": "Task update meeting." };
                }
            }

            fetch("/api/tasks", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    title: title,
                    tool_name: toolName,
                    tool_input: toolInput,
                    priority: priority
                })
            })
            .then(res => res.json())
            .then(data => {
                if (data.status === "queued") {
                    addLogEntry("System", "success", `Task added to SQLite queue: ID=${data.task_id} (${title})`);
                    document.getElementById("task-title").value = "";
                    document.getElementById("task-args").value = "";
                    refreshTaskQueue();
                } else {
                    alert("Submission failed: " + data.message);
                }
            })
            .catch(err => {
                console.error("Task submission error:", err);
                alert("Request error: " + err.message);
            });
        });
    }

    // ----------------------------------------------------
    // 8. Workspace & Task Queue Footer Displays
    // ----------------------------------------------------
    const filesContainer = document.getElementById("workspace-files");
    const taskQueueList = document.getElementById("task-queue-list");
    const statQueued = document.getElementById("stat-queued");
    const statRunning = document.getElementById("stat-running");
    const statCompleted = document.getElementById("stat-completed");
    const statFailed = document.getElementById("stat-failed");
    
    function refreshWorkspaceFiles() {
        fetch("/api/workspace")
        .then(res => res.json())
        .then(files => {
            if (files.length === 0) {
                filesContainer.innerHTML = '<span class="no-files">No files in workspace yet.</span>';
                return;
            }
            
            filesContainer.innerHTML = "";
            files.forEach(file => {
                const item = document.createElement("div");
                item.className = "file-item";
                
                let iconClass = "fa-file-lines";
                if (file.extension === ".c") iconClass = "fa-file-code";
                if (file.extension === ".md") iconClass = "fa-file-shield";
                if (file.extension === ".csv") iconClass = "fa-file-csv";
                
                const sizeKB = (file.size / 1024).toFixed(1);
                
                item.innerHTML = `
                    <i class="fa-solid ${iconClass}"></i>
                    <div class="file-info">
                        <span class="file-name">${file.name}</span>
                        <span class="file-size">${sizeKB} KB</span>
                    </div>
                `;
                
                item.addEventListener("click", () => {
                    addLogEntry("Workspace Explorer", "success", `Details loaded for ${file.name}.`);
                });
                
                filesContainer.appendChild(item);
            });
        })
        .catch(err => {
            console.error("Workspace API error:", err);
        });
    }

    function refreshTaskQueue() {
        fetch("/api/tasks")
        .then(res => res.json())
        .then(tasks => {
            if (tasks.length === 0) {
                taskQueueList.innerHTML = '<span class="no-tasks" style="font-size: 0.8rem; color: var(--text-muted); font-style: italic;">No active tasks in database.</span>';
                return;
            }
            
            taskQueueList.innerHTML = "";
            tasks.forEach(task => {
                const item = document.createElement("div");
                item.className = `task-card ${task.status}`;
                
                // Priority badges
                const pBadge = `<span class="badge-priority priority-${task.priority.toLowerCase()}">${task.priority.toUpperCase()}</span>`;
                
                // Status icon choices
                let statusIcon = "fa-spinner fa-spin";
                if (task.status === "completed") statusIcon = "fa-circle-check";
                if (task.status === "failed") statusIcon = "fa-circle-xmark";
                if (task.status === "retry") statusIcon = "fa-arrows-rotate fa-spin";
                
                item.innerHTML = `
                    <div style="display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1;">
                        <span class="task-card-title">${task.title}</span>
                        <span class="task-card-tool">${task.assigned_tool}</span>
                    </div>
                    <div style="display: flex; align-items: center; gap: 6px;">
                        ${pBadge}
                        <i class="fa-solid ${statusIcon}"></i>
                    </div>
                `;
                
                // Print detailed result in cockpit log on click
                item.addEventListener("click", () => {
                    const resultText = task.result ? task.result : "(Awaiting execution output details...)";
                    addLogEntry(
                        task.assigned_tool, 
                        task.status, 
                        `**Task Summary: ${task.title}**\n* ID: \`${task.id}\`\n* Status: \`${task.status}\` | Priority: \`${task.priority}\`\n* Created At: \`${task.created_at}\`\n* Completed At: \`${task.completed_at || "N/A"}\`\n\n**Output Findings**:\n${resultText}`
                    );
                });
                
                taskQueueList.appendChild(item);
            });
        })
        .catch(err => {
            console.error("Queue API fetch failed:", err);
        });

        // Sync statistics indicator
        fetch("/api/queue")
        .then(res => res.json())
        .then(data => {
            if (data.stats) {
                statQueued.innerText = data.stats.queued || 0;
                statRunning.innerText = data.stats.in_progress || 0;
                statCompleted.innerText = data.stats.completed || 0;
                statFailed.innerText = data.stats.failed || 0;
            }
        })
        .catch(err => console.error("Stats fetching error:", err));

        // Sync productivity inbox & calendar items
        refreshProductivityHub();
    }
    
    function refreshProductivityHub() {
        const inboxList = document.getElementById("inbox-list");
        const calendarList = document.getElementById("calendar-list");
        
        if (inboxList) {
            fetch("/api/inbox")
            .then(res => res.json())
            .then(data => {
                if (!data.emails || data.emails.length === 0) {
                    inboxList.innerHTML = '<span style="font-size: 0.8rem; color: var(--text-muted); font-style: italic;">No emails retrieved.</span>';
                    return;
                }
                
                inboxList.innerHTML = "";
                data.emails.forEach(email => {
                    const item = document.createElement("div");
                    item.style.padding = "6px 8px";
                    item.style.borderBottom = "1px solid rgba(220, 20, 60, 0.05)";
                    item.style.fontSize = "0.75rem";
                    item.style.display = "flex";
                    item.style.justifyContent = "space-between";
                    item.style.alignItems = "center";
                    item.style.gap = "8px";
                    
                    item.innerHTML = `
                        <div style="display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1;">
                            <span style="font-weight: 700; color: #ff2e2e; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${email.sender}</span>
                            <span style="color: #d4d4d4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${email.subject}</span>
                        </div>
                        <span style="font-size: 0.65rem; color: var(--text-muted); white-space: nowrap;">${email.time}</span>
                    `;
                    inboxList.appendChild(item);
                });
            })
            .catch(err => {
                console.error("Inbox fetching error:", err);
                inboxList.innerHTML = '<span style="font-size: 0.8rem; color: #ff2e2e; font-style: italic;">Sync error.</span>';
            });
        }
        
        if (calendarList) {
            fetch("/api/calendar")
            .then(res => res.json())
            .then(data => {
                if (!data.meetings || data.meetings.length === 0) {
                    calendarList.innerHTML = '<span style="font-size: 0.8rem; color: var(--text-muted); font-style: italic;">No calendar events loaded.</span>';
                    return;
                }
                
                calendarList.innerHTML = "";
                data.meetings.forEach(meet => {
                    const item = document.createElement("div");
                    item.style.padding = "6px 8px";
                    item.style.borderBottom = "1px solid rgba(220, 20, 60, 0.05)";
                    item.style.fontSize = "0.75rem";
                    item.style.display = "flex";
                    item.style.justifyContent = "space-between";
                    item.style.alignItems = "center";
                    item.style.gap = "8px";
                    
                    item.innerHTML = `
                        <div style="display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1;">
                            <span style="font-weight: 600; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${meet.title}</span>
                            <span style="font-size: 0.65rem; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">via ${meet.platform}</span>
                        </div>
                        <span style="font-size: 0.65rem; color: #d4af37; white-space: nowrap;">${meet.time}</span>
                    `;
                    calendarList.appendChild(item);
                });
            })
            .catch(err => {
                console.error("Calendar fetching error:", err);
                calendarList.innerHTML = '<span style="font-size: 0.8rem; color: #ff2e2e; font-style: italic;">Sync error.</span>';
            });
        }
    }
    
    // Initial file load
    refreshWorkspaceFiles();
    refreshTaskQueue();
    refreshProductivityHub();

    // Poll every 3 seconds to keep sync
    setInterval(refreshWorkspaceFiles, 3000);
    setInterval(refreshTaskQueue, 3000);
    setInterval(refreshProductivityHub, 10000); // Poll productivity widget slightly slower
});
