/**
 * OmniJarvis Conversational Core — chat.js
 * Frontend controller for the Jarvis Chat Interface
 * Handles: WebSocket sync, Speech Recognition, TTS, Waveform Rendering, Chat Bubbles
 */

document.addEventListener("DOMContentLoaded", () => {

    // ════════════════════════════════════════════════════════════
    // 1. STATE & DOM REFS
    // ════════════════════════════════════════════════════════════
    let ws = null;
    let micActive = false;
    let continuousMode = false;
    let isSpeaking = false;
    let micStream = null;
    let audioCtxMic = null;
    let analyserMic = null;
    let micDataArray = null;
    let recognition = null;
    let pendingTaskId = null;

    // Wave animation timers
    let userWaveAnimId = null;
    let jarvisWaveAnimId = null;

    // DOM refs
    const chatMessages      = document.getElementById("chat-messages");
    const textInput         = document.getElementById("chat-text-input");
    const btnSend           = document.getElementById("btn-send");
    const btnMic            = document.getElementById("btn-mic");
    const micIcon           = document.getElementById("mic-icon");
    const micRing           = document.getElementById("mic-ring");
    const ttsToggle         = document.getElementById("tts-toggle");
    const ttsAudio          = document.getElementById("tts-audio");
    const btnClear          = document.getElementById("btn-clear-chat");
    const navWsDot          = document.getElementById("nav-ws-dot");
    const navWsText         = document.getElementById("nav-ws-text");
    const avatarRingOuter   = document.getElementById("avatar-ring-outer");
    const avatarState       = document.getElementById("avatar-state");
    const avatarIcon        = document.getElementById("avatar-icon");
    const audioStatusText   = document.getElementById("audio-status-text");
    const typingIndicator   = document.getElementById("typing-indicator");
    const userWaveCanvas    = document.getElementById("user-waveform");
    const jarvisWaveCanvas  = document.getElementById("jarvis-waveform");
    const userWaveLabel     = document.getElementById("user-wave-label");
    const jarvisWaveLabel   = document.getElementById("jarvis-wave-label");
    const qsQueued          = document.getElementById("qs-queued");
    const qsRunning         = document.getElementById("qs-running");
    const qsDone            = document.getElementById("qs-done");

    // ════════════════════════════════════════════════════════════
    // 2. FLOATING PARTICLE CANVAS
    // ════════════════════════════════════════════════════════════
    const particleCanvas = document.getElementById("particle-canvas");
    if (particleCanvas) {
        const pCtx = particleCanvas.getContext("2d");
        const particles = [];
        const NUM_PARTICLES = 60;

        function resizeParticles() {
            particleCanvas.width  = window.innerWidth;
            particleCanvas.height = window.innerHeight;
        }
        resizeParticles();
        window.addEventListener("resize", resizeParticles);

        for (let i = 0; i < NUM_PARTICLES; i++) {
            particles.push({
                x:     Math.random() * window.innerWidth,
                y:     Math.random() * window.innerHeight,
                r:     Math.random() * 1.5 + 0.3,
                vx:    (Math.random() - 0.5) * 0.25,
                vy:    -Math.random() * 0.3 - 0.05,
                alpha: Math.random() * 0.4 + 0.05,
                gold:  Math.random() < 0.25
            });
        }

        function animateParticles() {
            pCtx.clearRect(0, 0, particleCanvas.width, particleCanvas.height);
            particles.forEach(p => {
                pCtx.beginPath();
                pCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                pCtx.fillStyle = p.gold
                    ? `rgba(212, 175, 55, ${p.alpha})`
                    : `rgba(220, 20, 60, ${p.alpha})`;
                pCtx.fill();

                p.x += p.vx;
                p.y += p.vy;
                if (p.y < -5) { p.y = particleCanvas.height + 5; p.x = Math.random() * particleCanvas.width; }
                if (p.x < -5) p.x = particleCanvas.width + 5;
                if (p.x > particleCanvas.width + 5) p.x = -5;
            });
            requestAnimationFrame(animateParticles);
        }
        animateParticles();
    }

    // ════════════════════════════════════════════════════════════
    // 3. WAVEFORM RENDERER
    // ════════════════════════════════════════════════════════════

    /** Resize a canvas to its container */
    function resizeCanvas(canvas) {
        const parent = canvas.parentElement;
        const dpr = window.devicePixelRatio || 1;
        const rect = parent.getBoundingClientRect();
        canvas.width  = rect.width  * dpr;
        canvas.height = (rect.height / 2 - 1) * dpr; // each canvas is half container
        canvas.style.width  = rect.width + "px";
        canvas.style.height = (rect.height / 2 - 1) + "px";
    }

    function resizeWaveCanvases() {
        if (userWaveCanvas)   resizeCanvas(userWaveCanvas);
        if (jarvisWaveCanvas) resizeCanvas(jarvisWaveCanvas);
    }

    resizeWaveCanvases();
    window.addEventListener("resize", resizeWaveCanvases);

    let userAngle = 0;
    let jarvisAngle = 0;

    /**
     * Draw the USER waveform:
     * - Standby: slow, low-amplitude crimson sine
     * - Listening (mic active): reactive FFT bars from microphone
     */
    function drawUserWave() {
        if (!userWaveCanvas) return;
        const ctx = userWaveCanvas.getContext("2d");
        const W = userWaveCanvas.width;
        const H = userWaveCanvas.height;

        ctx.clearRect(0, 0, W, H);

        // Trail fade
        ctx.fillStyle = "rgba(0,0,0,0.15)";
        ctx.fillRect(0, 0, W, H);

        ctx.beginPath();

        if (micActive && analyserMic && micDataArray) {
            // ── Reactive FFT visualization ──
            analyserMic.getByteFrequencyData(micDataArray);
            const sliceW = W / micDataArray.length;
            let x = 0;

            // Gradient for the reactive wave
            const grad = ctx.createLinearGradient(0, 0, W, 0);
            grad.addColorStop(0,   "rgba(255,46,78,0.6)");
            grad.addColorStop(0.5, "rgba(255,80,80,1)");
            grad.addColorStop(1,   "rgba(255,46,78,0.6)");
            ctx.strokeStyle = grad;
            ctx.lineWidth   = 2.5;
            ctx.shadowColor = "rgba(255,46,78,0.8)";
            ctx.shadowBlur  = 12;

            ctx.moveTo(0, H / 2);
            for (let i = 0; i < micDataArray.length; i++) {
                const v = micDataArray[i] / 255.0;
                const y = H / 2 - v * (H / 2) * 0.9;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
                x += sliceW;
            }
            // Mirror bottom half
            ctx.lineTo(W, H / 2);
            for (let i = micDataArray.length - 1; i >= 0; i--) {
                const v = micDataArray[i] / 255.0;
                const y = H / 2 + v * (H / 2) * 0.9;
                x -= sliceW;
                ctx.lineTo(x, y);
            }
            ctx.closePath();

            const fillGrad = ctx.createLinearGradient(0, 0, W, 0);
            fillGrad.addColorStop(0,   "rgba(255,46,78,0.05)");
            fillGrad.addColorStop(0.5, "rgba(255,80,80,0.15)");
            fillGrad.addColorStop(1,   "rgba(255,46,78,0.05)");
            ctx.fillStyle = fillGrad;
            ctx.fill();
        } else {
            // ── Ambient sine wave (standby) ──
            const amp   = 3 + Math.sin(userAngle * 0.3) * 1.5;
            const speed = 0.018;

            ctx.strokeStyle = "rgba(220, 20, 60, 0.35)";
            ctx.lineWidth   = 1.5;
            ctx.shadowColor = "rgba(220, 20, 60, 0.2)";
            ctx.shadowBlur  = 6;

            for (let px = 0; px < W; px++) {
                const xNorm = px / W;
                const y = H / 2 +
                    Math.sin(xNorm * 8 + userAngle) * amp +
                    Math.sin(xNorm * 3.5 + userAngle * 0.6) * (amp * 0.4);
                if (px === 0) ctx.moveTo(px, y);
                else ctx.lineTo(px, y);
            }
            userAngle += speed;
        }

        ctx.stroke();
        userWaveAnimId = requestAnimationFrame(drawUserWave);
    }

    /**
     * Draw the JARVIS waveform:
     * - Standby: flat golden line
     * - Speaking: multi-sine fluid gold wave
     */
    function drawJarvisWave() {
        if (!jarvisWaveCanvas) return;
        const ctx = jarvisWaveCanvas.getContext("2d");
        const W = jarvisWaveCanvas.width;
        const H = jarvisWaveCanvas.height;

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = "rgba(0,0,0,0.12)";
        ctx.fillRect(0, 0, W, H);

        ctx.beginPath();

        if (isSpeaking) {
            // ── Fluid overlapping golden waves ──
            const t = jarvisAngle;
            const amp1 = 18 + Math.sin(t * 0.4) * 6;
            const amp2 = 10 + Math.sin(t * 0.7 + 1.2) * 4;
            const amp3 = 6  + Math.sin(t * 1.1 + 2.4) * 3;

            // Glow pass
            ctx.shadowColor = "rgba(212,175,55,0.7)";
            ctx.shadowBlur  = 14;

            const grad = ctx.createLinearGradient(0, 0, W, 0);
            grad.addColorStop(0,    "rgba(212,175,55,0.4)");
            grad.addColorStop(0.35, "rgba(240,205,90,0.9)");
            grad.addColorStop(0.65, "rgba(240,205,90,0.9)");
            grad.addColorStop(1,    "rgba(212,175,55,0.4)");
            ctx.strokeStyle = grad;
            ctx.lineWidth = 2.8;

            for (let px = 0; px < W; px++) {
                const xn = px / W;
                const y = H / 2
                    + Math.sin(xn * 9 + t) * amp1
                    + Math.sin(xn * 5 + t * 1.3 + 0.8) * amp2
                    + Math.sin(xn * 13 + t * 0.7 - 1.1) * amp3;
                if (px === 0) ctx.moveTo(px, y);
                else          ctx.lineTo(px, y);
            }
            ctx.stroke();

            // Second subtle layer
            ctx.beginPath();
            ctx.strokeStyle = "rgba(212,175,55,0.15)";
            ctx.lineWidth = 1;
            ctx.shadowBlur = 0;
            for (let px = 0; px < W; px++) {
                const xn = px / W;
                const y = H / 2
                    + Math.sin(xn * 6 + t * 0.9 + Math.PI) * amp1 * 0.5
                    + Math.sin(xn * 11 + t * 1.5) * amp2 * 0.4;
                if (px === 0) ctx.moveTo(px, y);
                else          ctx.lineTo(px, y);
            }
            ctx.stroke();

            jarvisAngle += 0.055;
        } else {
            // ── Flat ambient pulse ──
            const amp   = 1.5 + Math.sin(jarvisAngle * 0.5) * 0.8;
            ctx.strokeStyle = "rgba(212,175,55,0.18)";
            ctx.lineWidth   = 1.2;
            ctx.shadowBlur  = 0;

            for (let px = 0; px < W; px++) {
                const xn = px / W;
                const y = H / 2 + Math.sin(xn * 5 + jarvisAngle) * amp;
                if (px === 0) ctx.moveTo(px, y);
                else          ctx.lineTo(px, y);
            }
            ctx.stroke();

            jarvisAngle += 0.012;
        }

        jarvisWaveAnimId = requestAnimationFrame(drawJarvisWave);
    }

    // Start both waves immediately
    drawUserWave();
    drawJarvisWave();

    // ════════════════════════════════════════════════════════════
    // 4. AVATAR & STATE HELPERS
    // ════════════════════════════════════════════════════════════

    function setAvatarState(state) {
        // state: 'standby' | 'listening' | 'speaking' | 'processing'
        avatarRingOuter.className = "avatar-ring-outer";
        avatarState.className     = "avatar-state";
        avatarIcon.className      = "fa-solid fa-brain avatar-icon";

        switch (state) {
            case "listening":
                avatarRingOuter.classList.add("listening");
                avatarState.classList.add("listening");
                avatarState.textContent = "Listening";
                audioStatusText.textContent = "LISTENING — Speak now...";
                audioStatusText.style.color = "var(--crimson-bright)";
                userWaveLabel.classList.add("active-wave");
                jarvisWaveLabel.classList.remove("active-wave");
                break;
            case "speaking":
                avatarRingOuter.classList.add("speaking");
                avatarState.classList.add("speaking");
                avatarIcon.classList.add("speaking");
                avatarState.textContent = "Speaking";
                audioStatusText.textContent = "JARVIS SPEAKING — Audio playback active";
                audioStatusText.style.color = "var(--gold)";
                jarvisWaveLabel.classList.add("active-wave");
                userWaveLabel.classList.remove("active-wave");
                break;
            case "processing":
                avatarState.textContent = "Processing";
                audioStatusText.textContent = "PROCESSING — Task executing in background...";
                audioStatusText.style.color = "var(--text-muted)";
                userWaveLabel.classList.remove("active-wave");
                jarvisWaveLabel.classList.remove("active-wave");
                break;
            default: // standby
                avatarState.textContent = "Standby";
                audioStatusText.textContent = continuousMode 
                    ? "Continuous Voice Mode Active — Listening..."
                    : "Voice Command Standby — Click Mic to Speak";
                audioStatusText.style.color = continuousMode ? "var(--crimson)" : "";
                userWaveLabel.classList.remove("active-wave");
                jarvisWaveLabel.classList.remove("active-wave");
        }
    }

    // ════════════════════════════════════════════════════════════
    // 5. CHAT BUBBLE RENDERER
    // ════════════════════════════════════════════════════════════

    function formatMarkdown(text) {
        if (!text) return "";
        // Sanitize
        let s = text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
        // Code blocks
        s = s.replace(/```([\s\S]*?)```/g, "<pre><code>$1</code></pre>");
        // Inline code
        s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
        // Bold
        s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
        // Italic
        s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
        // Newlines
        s = s.replace(/\n/g, "<br>");
        return s;
    }

    function addBubble(role, content, extraClass = "") {
        const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        const isUser   = role === "user";
        const isSystem = role === "system";

        const wrap = document.createElement("div");
        wrap.className = `chat-bubble ${isUser ? "user-bubble" : "jarvis-bubble"} ${extraClass}`;

        if (isSystem) wrap.className = "chat-bubble jarvis-bubble system-bubble";

        const avatarIcon  = isUser
            ? `<i class="fa-solid fa-user"></i>`
            : `<i class="fa-solid fa-brain"></i>`;
        const avatarClass = isUser ? "user-bav" : "jarvis-bav";
        const senderName  = isUser ? "You" : (isSystem ? "System" : "Jarvis");

        wrap.innerHTML = `
            <div class="bubble-avatar ${avatarClass}">${avatarIcon}</div>
            <div class="bubble-body">
                <div class="bubble-sender">${senderName}</div>
                <div class="bubble-text">${formatMarkdown(content)}</div>
                <div class="bubble-meta">${now} ${isSystem ? "· System Event" : (isUser ? "· You" : "· Jarvis AI Core")}</div>
            </div>
        `;

        chatMessages.appendChild(wrap);
        chatMessages.scrollTo({ top: chatMessages.scrollHeight, behavior: "smooth" });
        return wrap;
    }

    function showTyping(show) {
        if (show) {
            typingIndicator.classList.add("visible");
            chatMessages.scrollTo({ top: chatMessages.scrollHeight, behavior: "smooth" });
        } else {
            typingIndicator.classList.remove("visible");
        }
    }

    // ════════════════════════════════════════════════════════════
    // 6. WEBSOCKET
    // ════════════════════════════════════════════════════════════

    function connectWS() {
        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
        ws = new WebSocket(`${proto}//${window.location.host}/ws`);

        ws.onopen = () => {
            navWsDot.className  = "status-dot-nav connected";
            navWsText.textContent = "Live";
            refreshQueueStats();
        };

        ws.onclose = () => {
            navWsDot.className  = "status-dot-nav offline";
            navWsText.textContent = "Reconnecting...";
            setTimeout(connectWS, 3000);
        };

        ws.onerror = err => {
            console.error("WebSocket error:", err);
        };

        ws.onmessage = event => {
            try {
                const data = JSON.parse(event.data);
                handleWsMessage(data);
            } catch (e) {
                console.error("WS parse error:", e);
            }
        };
    }

    function handleWsMessage(data) {
        const { node, status, message } = data;

        // Refresh queue stats on any non-system event
        if (node !== "System") refreshQueueStats();

        // Show task progress as system bubble
        if (status === "active") {
            showTyping(true);
            setAvatarState("processing");
            return;
        }

        if (status === "failure") {
            showTyping(false);
            addBubble("system",
                `⚠️ **Task failed** on \`${node}\`.\n\n${message}`, "");
            setAvatarState("standby");
            return;
        }

        if (status === "success" && message.includes("completed")) {
            showTyping(false);
            // Extract analysis text from the task_completed payload
            let outputText = message;
            const analysisIdx = message.indexOf("*Analysis Output*:\n");
            if (analysisIdx !== -1) {
                outputText = message.slice(analysisIdx + "*Analysis Output*:\n".length).trim();
            }

            if (outputText && outputText !== message) {
                addBubble("jarvis", outputText);
                if (ttsToggle && ttsToggle.checked) {
                    speakText(outputText);
                } else {
                    setAvatarState("standby");
                }
            } else {
                // Generic completion ack
                addBubble("system", `✓ Task completed by \`${node}\`.`);
                setAvatarState("standby");
            }
        }
    }

    connectWS();

    // ════════════════════════════════════════════════════════════
    // 7. SEND TEXT COMMAND
    // ════════════════════════════════════════════════════════════

    function sendTextCommand(text) {
        if (!text.trim()) return;

        addBubble("user", text);
        textInput.value = "";
        textInput.style.height = "auto";

        showTyping(true);
        setAvatarState("processing");

        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ action: "chat", prompt: text }));
        } else {
            // Fallback: use REST API via voice-command endpoint
            fetch("/api/voice-command", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text: text })
            })
            .then(r => r.json())
            .then(data => {
                showTyping(false);
                if (data.error) {
                    addBubble("system", `⚠️ Error: ${data.error}`);
                    setAvatarState("standby");
                } else {
                    addBubble("jarvis", data.spoken_confirmation);
                    if (ttsToggle && ttsToggle.checked) {
                        speakText(data.spoken_confirmation);
                    } else {
                        setAvatarState("standby");
                    }
                }
            })
            .catch(err => {
                showTyping(false);
                addBubble("system", `⚠️ Connection error: ${err.message}`);
                setAvatarState("standby");
            });
        }
    }

    btnSend.addEventListener("click", () => {
        sendTextCommand(textInput.value);
    });

    textInput.addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            sendTextCommand(textInput.value);
        }
    });

    // Auto-resize textarea
    textInput.addEventListener("input", () => {
        textInput.style.height = "auto";
        textInput.style.height = Math.min(textInput.scrollHeight, 160) + "px";
    });

    // Clear chat
    btnClear.addEventListener("click", () => {
        chatMessages.innerHTML = "";
        addBubble("jarvis",
            "Conversation cleared. Awaiting your next command, Sarvesh.");
    });

    // ════════════════════════════════════════════════════════════
    // 8. SPEECH RECOGNITION
    // ════════════════════════════════════════════════════════════

    const SpeechRecognitionClass =
        window.SpeechRecognition || window.webkitSpeechRecognition;

    if (SpeechRecognitionClass) {
        recognition = new SpeechRecognitionClass();
        recognition.continuous      = false;
        recognition.interimResults  = false;
        recognition.lang            = "en-US";

        recognition.onstart = async () => {
            micActive = true;
            btnMic.classList.add("active");
            setAvatarState("listening");

            // Wire up real mic stream for reactive waveform
            try {
                micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                audioCtxMic = new AudioCtx();
                analyserMic = audioCtxMic.createAnalyser();
                analyserMic.fftSize = 512;
                const src = audioCtxMic.createMediaStreamSource(micStream);
                src.connect(analyserMic);
                micDataArray = new Uint8Array(analyserMic.frequencyBinCount);
            } catch (err) {
                console.warn("Mic stream unavailable:", err);
            }
        };

        recognition.onresult = event => {
            const transcript = event.results[0][0].transcript.trim();
            if (!transcript) return;

            // Show user's spoken text as bubble
            addBubble("user", `🎙 ${transcript}`);
            showTyping(true);
            setAvatarState("processing");

            // Submit to voice-command API
            fetch("/api/voice-command", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text: transcript })
            })
            .then(r => r.json())
            .then(data => {
                if (data.error) {
                    showTyping(false);
                    addBubble("system", `⚠️ Voice processing failed: ${data.error}`);
                    setAvatarState("standby");
                } else {
                    // Task queued – WS will deliver outcome
                    pendingTaskId = data.task_id;
                    addBubble("system",
                        `Task queued: **${data.spoken_confirmation}**\nTask ID: \`${data.task_id}\``);
                    // If WS not delivering — fallback TTS on confirmation
                    if (!ws || ws.readyState !== WebSocket.OPEN) {
                        showTyping(false);
                        if (ttsToggle && ttsToggle.checked) {
                            speakText(data.spoken_confirmation);
                        } else {
                            setAvatarState("standby");
                        }
                    }
                }
            })
            .catch(err => {
                showTyping(false);
                addBubble("system", `⚠️ ${err.message}`);
                setAvatarState("standby");
            });
        };

        recognition.onerror = event => {
            console.error("Speech recognition error:", event.error);
            if (event.error !== "no-speech") {
                addBubble("system", `⚠️ Speech recognition error: \`${event.error}\``);
            }
            // In continuous mode, don't fully shut down on no-speech, just restart
            if (continuousMode && event.error === "no-speech") {
                try { recognition.start(); } catch(e){}
            } else {
                stopMic();
            }
        };

        recognition.onend = () => {
            micActive = false; // The browser stopped listening
            
            if (continuousMode && !isSpeaking && !typingIndicator.classList.contains("visible")) {
                // If we are in continuous mode and Jarvis isn't currently speaking or processing, 
                // immediately resume listening
                try { recognition.start(); } catch(e){}
            } else if (!continuousMode) {
                stopMic();
            } else {
                // Continuous mode is ON, but we are waiting for Jarvis to finish speaking or processing
                // We just update the UI
                btnMic.classList.remove("active");
                audioStatusText.textContent = "Waiting for Jarvis to finish...";
            }
        };
    }

    function stopMic() {
        micActive = false;
        continuousMode = false;
        btnMic.classList.remove("active");
        btnMic.classList.remove("continuous");

        if (micStream) {
            micStream.getTracks().forEach(t => t.stop());
            micStream = null;
        }
        if (audioCtxMic && audioCtxMic.state !== "closed") {
            audioCtxMic.close();
            audioCtxMic = null;
        }
        analyserMic  = null;
        micDataArray = null;

        if (avatarState.textContent === "Listening") {
            setAvatarState("standby");
        }
    }

    btnMic.addEventListener("click", () => {
        if (!SpeechRecognitionClass) {
            addBubble("system",
                "⚠️ Speech recognition is not supported in this browser. Please use Chrome or Edge.");
            return;
        }

        if (micActive && continuousMode) {
            // Click to turn OFF continuous mode completely
            continuousMode = false;
            recognition.stop();
            btnMic.classList.remove("continuous");
            addBubble("system", "Continuous Voice Mode: **Deactivated**");
        } else if (micActive && !continuousMode) {
            // Currently active but not continuous? Switch to continuous
            continuousMode = true;
            btnMic.classList.add("continuous");
            addBubble("system", "Continuous Voice Mode: **Activated**");
        } else {
            // Start continuous mode automatically on click
            continuousMode = true;
            btnMic.classList.add("continuous");
            addBubble("system", "Continuous Voice Mode: **Activated**");
            
            // Cancel any ongoing TTS
            if (ttsAudio) {
                ttsAudio.pause();
                ttsAudio.src = "";
            }
            isSpeaking = false;
            try {
                recognition.start();
            } catch (e) {
                // recognition might already be started
                console.warn("Recognition start error:", e);
            }
        }
    });

    // ════════════════════════════════════════════════════════════
    // 9. TEXT-TO-SPEECH
    // ════════════════════════════════════════════════════════════

    function speakText(text) {
        if (!ttsToggle || !ttsToggle.checked) return;
        if (!text || !text.trim()) return;

        // Sanitize — remove markdown symbols for cleaner speech
        const clean = text
            .replace(/\*\*([^*]+)\*\*/g, "$1")
            .replace(/\*([^*]+)\*/g, "$1")
            .replace(/`([^`]+)`/g, "$1")
            .replace(/#{1,6}\s/g, "")
            .replace(/<[^>]+>/g, "")
            .trim()
            .slice(0, 800); // cap length

        isSpeaking = true;
        setAvatarState("speaking");

        const encoded = encodeURIComponent(clean);
        ttsAudio.src = `/api/synthesize?text=${encoded}`;

        ttsAudio.onended = () => {
            isSpeaking = false;
            setAvatarState("standby");
            
            // Auto-restart listening if continuous mode is ON
            if (continuousMode && !micActive) {
                try { recognition.start(); } catch (e) {}
            }
        };
        ttsAudio.onerror = () => {
            isSpeaking = false;
            setAvatarState("standby");
            console.warn("TTS audio error");
        };
        ttsAudio.play().catch(err => {
            isSpeaking = false;
            setAvatarState("standby");
            console.error("TTS playback error:", err);
        });
    }

    // ════════════════════════════════════════════════════════════
    // 10. QUEUE STATS
    // ════════════════════════════════════════════════════════════

    function refreshQueueStats() {
        fetch("/api/queue")
            .then(r => r.json())
            .then(data => {
                if (data.stats) {
                    const q = data.stats.queued     || 0;
                    const r = data.stats.in_progress || 0;
                    const d = data.stats.completed  || 0;

                    if (qsQueued)  qsQueued.textContent  = q;
                    if (qsRunning) {
                        qsRunning.textContent = r;
                        qsRunning.className   = r > 0 ? "qs-val gold" : "qs-val";
                    }
                    if (qsDone)    qsDone.textContent    = d;
                }
            })
            .catch(() => {}); // silent
    }

    // Poll queue stats every 8 seconds
    refreshQueueStats();
    setInterval(refreshQueueStats, 8000);

    // ════════════════════════════════════════════════════════════
    // 11. INITIAL GREETING VOICE
    // ════════════════════════════════════════════════════════════

    // Speak the intro greeting after 1.5s (if TTS is enabled)
    setTimeout(() => {
        if (ttsToggle && ttsToggle.checked) {
            speakText(
                "Good day, Sarvesh. Jarvis Conversational Core online. How may I assist you today?"
            );
        }
    }, 1500);

});
