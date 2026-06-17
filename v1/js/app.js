        // --- Starfield ---
        (function(){
            const cv = document.getElementById('stars');
            const cx = cv.getContext('2d');
            let W, H, pts = [];
            function resize() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
            resize(); window.addEventListener('resize', resize);
            for(let i=0; i<80; i++) pts.push({
                x: Math.random()*innerWidth, y: Math.random()*innerHeight, 
                r: Math.random()*1.5, s: Math.random()*0.3 + 0.05, o: Math.random()*0.4 + 0.1
            });
            (function loop(){
                cx.clearRect(0,0,W,H);
                pts.forEach(p => {
                    p.y -= p.s;
                    if(p.y < -5) p.y = H + 5;
                    cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, Math.PI*2);
                    cx.fillStyle = `rgba(201, 168, 76, ${p.o})`; cx.fill();
                });
                requestAnimationFrame(loop);
            })();
        })();

        // --- Data ---

        let state = {
            clientCount: 0,
            maxClients: 3,
            currentClient: null,
            cards: [],
            isProcessing: false,
            isReading: false,
            fetchCompleted: false,
            previousClients: [],
            usedThemes: [],
            // Pre-generated client slots: each entry is { clientData, qaPromise }
            pregenQueue: [],
            sessionGrades: []
        };

        // --- Skip Controller (spacebar skips narration delays & typeWriter, but NOT API fetches) ---
        window._skipCtrl = {
            _resolve: null,
            skipped: false,
            register(fn) {
                // fn is called immediately on skip to flush typeWriter, or null for plain delays
                this._resolve = fn || null;
                this.skipped = false;
            },
            trigger() {
                this.skipped = true;
                if (this._resolve) { this._resolve(); this._resolve = null; }
            },
            clear() {
                this._resolve = null;
                this.skipped = false;
            }
        };

        // Delay that resolves immediately when spacebar is pressed
        function skippableDelay(ms) {
            return new Promise(resolve => {
                const tid = setTimeout(resolve, ms);
                window._skipCtrl.register(() => { clearTimeout(tid); resolve(); });
            });
        }

        // Robust fetch wrapper with retry and timeout

        // --- 1. Monologue ---
        async function startMonologue() {
            // 나레이션 고정 텍스트 — AI 생성 없이 항상 동일
            const MONOLOGUE_LINES = [
                "2040년, 네온사인마저 차갑게 식어버린 서울의 어두운 뒷골목.",
                "나는 그곳에 숨어든 타로 점성술사다.",
                "",
                "정부가 모든 시민의 자아를 강제로 규정하고 감시하는 '디지털 더블' 시대.",
                "사람들은 기계 속의 허상과 진짜 자신 사이에서 자아를 잃어버린 채 이곳을 찾아온다.",
                "",
                "오늘 밤도, 차가운 빗소리 너머로 누군가 문을 두드린다."
            ];
            const textEl = document.getElementById('monologue-text');
            textEl.innerHTML = '';

            for (let i = 0; i < MONOLOGUE_LINES.length; i++) {
                const line = MONOLOGUE_LINES[i];
                if (line === '') {
                    textEl.innerHTML += '<br>';
                } else {
                    const span = document.createElement('span');
                    textEl.appendChild(span);
                    await typeWriter(span, line, 38);
                    if (i < MONOLOGUE_LINES.length - 1) textEl.innerHTML += '<br>';
                }
            }

            await skippableDelay(500);
            const btn = document.getElementById('start-btn');
            btn.disabled = false;
            btn.classList.remove('hidden');
            btn.classList.add('fade-in');
            btn.onclick = () => {
                btn.disabled = true;
                document.getElementById('monologue-overlay').style.opacity = '0';
                setTimeout(() => {
                    document.getElementById('monologue-overlay').style.display = 'none';
                    startNextClient();
                }, 2000);
            };

            // ── 백그라운드 프리제네레이션 (나레이션과 동시에 시작) ──────────────
            // 슬롯 Promise 먼저 초기화 → startNextClient에서 await 가능
            // Promise를 state에 저장 → readCard에서 완료 여부 확인 가능
            initPregenSlots();
            state.pregenPromise = pregenerateAllClients();
        }

        // --- Ritual Overlay (v2 iframe) ---
        function showRitualOverlay() {
            const overlay = document.getElementById('ritual-overlay');
            const frame   = document.getElementById('ritual-frame');
            // Each client gets a different ritual scene: client 1=shuffle, 2=incense, 3=bell
            const sceneNum = state.clientCount;
            frame.src = '../v2/index.html?scene=' + sceneNum;
            overlay.classList.remove('hidden');
            void overlay.offsetWidth;
            overlay.style.opacity = '1';
        }

        function hideRitualOverlay() {
            const overlay = document.getElementById('ritual-overlay');
            overlay.style.opacity = '0';
            setTimeout(() => {
                overlay.classList.add('hidden');
                // Unload iframe to free resources
                document.getElementById('ritual-frame').src = '';
            }, 900);
        }

        // --- Ritual completion handler ---
        // Exposed on window so v2 iframe can call window.parent.onRitualComplete() directly
        window.onRitualComplete = function(focusScore) {
            // Display focus score in depth widget
            if (typeof focusScore === 'number') {
                const scoreEl  = document.getElementById('ritual-score-val');
                const scoreBox = document.getElementById('ritual-score-display');
                if (scoreEl)  scoreEl.textContent = focusScore;
                if (scoreBox) scoreBox.classList.remove('hidden');
            }

            // Store ritual focus score on current client for reading context
            if (state.currentClient && typeof focusScore === 'number') {
                state.currentClient.ritualScore = focusScore;
            }
            hideRitualOverlay();

            // After ritual: spread cards (client already loaded)
            setTimeout(async () => {
                const centerMsg = document.getElementById('center-message');
                centerMsg.innerHTML = "엉킨 실타래 같은 운명을 마주하기 위해,<br>카드를 펼쳐냅니다...";
                centerMsg.style.opacity = '1';

                // Show depth control widget before spreading cards
                document.getElementById('depth-control-widget').classList.remove('hidden');

                initCards();
                await skippableDelay(3000);
                centerMsg.style.opacity = '0';
                await skippableDelay(1000);
                centerMsg.innerHTML = "당신의 손끝이 머무는, 가장 이끌리는 카드 한 장을 선택하십시오.";
                centerMsg.style.opacity = '1';
                spreadCards();
            }, 1000);
        };

        // Keep postMessage as secondary backup
        window.addEventListener('message', (e) => {
            if (e.data && e.data.type === 'RITUAL_COMPLETE') {
                window.onRitualComplete(e.data.focusScore);
            }
        });


        // ── Q&A Phase: generate 3 rounds × 3 questions + responses ──────────
        const _qaFallback = {
            rounds: [
                { questions: [
                    { q: "지금 이 상황에서 가장 무겁게 느껴지는 감정이 무엇인가요?",         response: "두려움인 것 같아요. 내가 진짜인지 더블이 진짜인지 모르겠는 그 두려움이요." },
                    { q: "이 고민을 처음 인식했을 때 어떤 기분이었나요?",                   response: "처음엔 그냥 불편함이었어요. 그런데 시간이 지날수록 점점 더 커졌어요." },
                    { q: "지금 이 순간, 마음속에 가장 먼저 떠오르는 말이 있다면요?",        response: "...사라지고 싶다는 말이요. 더블이 아니라 제가요." }
                ]},
                { questions: [
                    { q: "디지털 더블이 존재하지 않았다면, 지금과는 어떻게 달랐을까요?",   response: "훨씬 자유로웠겠죠. 아니면... 더 외로웠을지도요. 모르겠어요." },
                    { q: "시스템이 당신에 대해 가장 잘못 이해하고 있는 것이 있다면요?",    response: "제가 원하는 것이요. 시스템은 효율을 원하는 줄 알지만, 전 그냥 연결을 원해요." },
                    { q: "이 상황을 가까운 사람에게 설명한다면 어떻게 말할 것 같아요?",   response: "아마 설명 못 할 것 같아요. 믿어주지 않을 것 같아서요." }
                ]},
                { questions: [
                    { q: "지금으로부터 1년 뒤, 어떤 모습이 되어 있기를 바라나요?",         response: "그냥 평범하게 살고 싶어요. 아무도 절 감시하지 않는 그런 삶이요." },
                    { q: "이 상황에서 당신에게 가장 필요한 것이 무엇인지 말해줄 수 있나요?", response: "용기요. 뭔가를 선택할 수 있는 용기." },
                    { q: "오늘 이 자리에 오게 만든 결정적인 순간이 있었나요?",              response: "어젯밤 더블의 기억을 제 기억인 줄 알고 울었어요. 그때 깨달았어요." }
                ]}
            ]
        };

        // ── 프리제네레이션: Promise 슬롯 기반 (await 가능한 개별 슬롯) ─────────────
        // 게임 시작 시 3개의 빈 Promise 슬롯을 미리 만들어두고,
        // startNextClient가 해당 슬롯을 await → 데이터 준비 시 자동 진행
        function initPregenSlots() {
            state.pregenSlots = Array.from({ length: state.maxClients }, () => {
                let resolve;
                const promise = new Promise(r => { resolve = r; });
                return { promise, resolve, data: null };
            });
        }

        async function pregenerateAllClients() {
            const depthVal = document.getElementById('depth-slider').value;
            let jsonInstruction = '';
            if (depthVal === '1') {
                jsonInstruction = `{
  "name": "한국어 실제 성명 (예: 김수현, 박지민)",
  "age": 20~60 사이 정수,
  "job": "2040년 서울의 미래직업 (예: 디지털 추모관 큐레이터)",
  "background": "1문장. 타로술사에게 직접 말하는 1인칭 고백 어투. '저는' 또는 '나는'으로 시작. 일상 대화체처럼 자연스럽게.",
  "dilemma": "1문장. 지금 이 자리에서 상담사에게 털어놓는 핵심 고민. 1인칭 대화체.",
  "mood": "desperate / confused / angry / hopeful / resigned 중 하나"
}`;
            } else if (depthVal === '3') {
                jsonInstruction = `{
  "name": "한국어 실제 성명 (예: 이도현, 최서연)",
  "age": 20~60 사이 정수,
  "job": "2040년 서울의 구체적인 미래직업 (예: 의식 백업팀 수석 아키텍트)",
  "background": "4~5문장. 타로술사 앞에서 털어놓는 1인칭 고백. '저는', '제가', '나는', '내가' 사용. 구체적인 기억, 수치심, 슬픔이 담긴 문학적이면서도 실제 상담하듯 자연스러운 어투.",
  "dilemma": "3~4문장. 상담사에게 직접 말하는 실존적 위기. 1인칭 대화체. 시적이지만 날것의 감정이 담긴.",
  "mood": "desperate / confused / angry / hopeful / resigned 중 하나"
}`;
            } else {
                jsonInstruction = `{
  "name": "한국어 실제 성명 (예: 정하은, 오세진)",
  "age": 20~60 사이 정수,
  "job": "2040년 서울의 미래직업 (예: 메타버스 장례사, 자아 정화 기술자)",
  "background": "2~3문장. 타로술사에게 직접 말하는 1인칭 고백 어투. '저는', '제가', '나는' 사용. 낯선 사람에게 처음 마음을 여는 것처럼 조심스럽지만 솔직하게.",
  "dilemma": "1~2문장. 지금 이 자리에서 직접 털어놓는 핵심 갈등. 무겁고 날것의 1인칭 대화체.",
  "mood": "desperate / confused / angry / hopeful / resigned 중 하나"
}`;
            }

            const sysPrompt = `You are a storyteller for a dark, cyber-mystical narrative game set in 2040 Seoul.
The government and tech conglomerates run the 'Digital Double' system—highly sophisticated AI avatars that simulate every citizen's behavior, choices, and future.
Create a visitor who comes to a hidden tarot reader seeking guidance on a deeply personal, existential crisis caused by this system.
Avoid generic cyberpunk tropes. Make it emotional, poetic, and philosophical.
Output in this exact JSON format:
${jsonInstruction}
Do not write any other markdown or conversational filler outside the JSON block. Output ONLY the JSON block.`;

            const resolvedClients = [];

            for (let i = 0; i < state.maxClients; i++) {
                const availableThemes = SCENARIO_THEMES.filter(t => !state.usedThemes.includes(t.theme));
                const pool = availableThemes.length > 0 ? availableThemes : SCENARIO_THEMES;
                const theme = pool[Math.floor(Math.random() * pool.length)];
                state.usedThemes.push(theme.theme);

                const previousClientsText = resolvedClients
                    .map((c, idx) => `이전 내담자 ${idx+1}: 직업 [${c.job}], 고민 [${c.dilemma}]`)
                    .join('\n') || '없음';

                const userPrompt = `새로운 손님을 만들어줘.
이번 내담자의 사연 테마와 가이드라인은 다음과 같아:
테마: ${theme.theme}\n가이드라인: ${theme.guide}

[중요 금지사항]
1. 다음 이전 내담자들과 겹치거나 비슷한 직업, 연령대, 배경 설정, 갈등 양상을 절대로 반복하지 말고 완전히 색다른 인물과 직업, 사연으로 생성해줘:
${previousClientsText}
2. 생성되는 모든 텍스트에 절대로 영어를 쓰지 마. 필수 명칭은 한국어 발음 표기로만 사용해.

위 테마에 부합하면서 디지털 더블 세계관만의 씁쓸하고 독특한 SF적 딜레마를 한국어로 100% 담아줘.`;

                let clientData;
                try {
                    const raw = await ollamaFetch([
                        { role: 'system', content: sysPrompt },
                        { role: 'user',   content: userPrompt }
                    ]);
                    clientData = JSON.parse(raw.replace(/```json/gi,'').replace(/```/g,'').trim());
                    console.log(`[Pregen] ✓ 내담자 ${i+1} 배경 완료:`, clientData.name);
                } catch(e) {
                    console.error(`[Pregen] ✗ 내담자 ${i+1} 생성 실패:`, e);
                    clientData = {
                        name: `내담자 ${i+1}`, age: 30 + i * 7, job: '신원 불명',
                        background: `디지털 더블 시스템 속에서 자신의 실체를 의심하며 이곳을 찾아왔습니다.`,
                        dilemma: `기계 속의 내가 진짜인지, 살과 뼈를 가진 내가 진짜인지 혼란스럽습니다.`,
                        mood: 'confused'
                    };
                }

                resolvedClients.push(clientData);

                // Ollama는 동시 요청 불가 → QA도 await해서 순차 처리
                console.log(`[Pregen] 내담자 ${i+1} QA 생성 중...`);
                let qaData;
                try {
                    qaData = await generateQAOptions(clientData);
                    console.log(`[Pregen] ✓ 내담자 ${i+1} QA 완료`);
                } catch(e) {
                    console.warn(`[Pregen] QA 실패, fallback 사용`, e);
                    qaData = _qaFallback;
                }

                // Resolve the pre-created slot Promise so startNextClient can proceed
                state.pregenSlots[i].data = { clientData, qaPromise: Promise.resolve(qaData) };
                state.pregenSlots[i].resolve({ clientData, qaPromise: Promise.resolve(qaData) });
                console.log(`[Pregen] 슬롯 ${i+1} 해제 — startNextClient 진행 가능`);
            }
            console.log('[Pregen] 전체 배경 생성 완료');
        }


        async function generateQAOptions(clientData) {
            const prompt = `You are a dialogue writer for a dark, cyber-mystical game set in 2040 Seoul.
A tarot reader is about to read cards for a client. Generate 3 rounds of questions the tarot reader might ask the client to understand them better, and write the client's authentic spoken response for EACH question option.

Return ONLY a valid JSON object in this exact format (no markdown, no extra text):
{
  "rounds": [
    { "questions": [
        {"q": "질문 텍스트", "response": "내담자 응답 텍스트"},
        {"q": "질문 텍스트", "response": "내담자 응답 텍스트"},
        {"q": "질문 텍스트", "response": "내담자 응답 텍스트"}
    ]},
    { "questions": [ ... 3 items ... ] },
    { "questions": [ ... 3 items ... ] }
  ]
}

Rules:
- All text MUST be 100% Korean (no English words at all)
- Questions are from the tarot reader's perspective — what would you ask to understand this person's soul?
- Round 1: explore the client's current emotional state
- Round 2: explore their relationship with the Digital Double / system
- Round 3: explore their hopes or what they are truly seeking
- Responses are the CLIENT speaking in first person (저는 / 제가 / 나는), 1-3 sentences, emotionally raw and authentic
- Make everything specific to this client's background and dilemma`;

            const userMsg = `손님 정보: ${clientData.name}, ${clientData.age}세, ${clientData.job}
배경: ${clientData.background}
고민: ${clientData.dilemma}`;

            try {
                const result = await ollamaFetch([
                    { role: 'system', content: prompt },
                    { role: 'user',   content: userMsg }
                ]);
                const cleaned = result.replace(/```json/gi,'').replace(/```/g,'').trim();
                const parsed  = JSON.parse(cleaned);
                if (parsed.rounds && parsed.rounds.length === 3) return parsed;
                return _qaFallback;
            } catch(e) {
                console.warn('QA generation failed, using fallback:', e);
                return _qaFallback;
            }
        }

        async function runQAPhase() {
            const qaOverlay   = document.getElementById('qa-overlay');
            const chatMessages= document.getElementById('qa-chat-messages');
            const thinking    = document.getElementById('qa-thinking');
            const inputEl     = document.getElementById('qa-chat-input');
            const sendBtn     = document.getElementById('qa-chat-send-btn');
            const proceedBtn  = document.getElementById('qa-proceed-btn');
            const countEl     = document.getElementById('qa-chat-count');
            const nameLabel   = document.getElementById('qa-client-name-label');

            const MAX_TURNS = 5;
            let turnCount = 0;

            // ── 초기화 ───────────────────────────────────────────────
            chatMessages.innerHTML = '';
            inputEl.value = '';
            proceedBtn.classList.add('hidden');
            countEl.textContent = `0 / ${MAX_TURNS}`;
            nameLabel.textContent = state.currentClient.name || '내담자';
            if (!state.currentClient.qaHistory) state.currentClient.qaHistory = [];

            // Show overlay
            qaOverlay.classList.remove('hidden');
            void qaOverlay.offsetWidth;
            qaOverlay.classList.add('visible');

            // 첫 말: 내담자 자기 소개 한 마디
            const greetBubble = document.createElement('div');
            greetBubble.className = 'chat-bubble client';
            greetBubble.innerHTML = `<div class="chat-bubble-label">${state.currentClient.name}</div>${state.currentClient.background || state.currentClient.dilemma}`;
            chatMessages.appendChild(greetBubble);

            // ── 내담자 응답 생성 헬퍼 ───────────────────────────────
            async function askClient(question) {
                const c = state.currentClient;
                const historyLines = (c.qaHistory || [])
                    .map(h => `점성술사: ${h.q}\n${c.name}: ${h.response}`)
                    .join('\n');

                const sysPrompt = `당신은 2040년 서울에 사는 ${c.name}(${c.age}세, ${c.job})입니다.
지금 타로술사를 찾아온 상황입니다. 당신의 배경과 고민은 다음과 같습니다:
배경: ${c.background || ''}
고민: ${c.dilemma}

[지침]
- 타로술사의 질문에 자신의 입장에서 솔직하게, 1~3문장으로 대답하세요.
- 어투는 실제 상담 받는 것처럼 자연스럽고 진솔하게. 문학적 수식 없이.
- 이전 대화의 흐름을 이어받아 일관되게 대답하세요.
- 100% 한국어만 사용하세요. 영어 금지.
- JSON이나 마크다운 없이 대화문만 출력하세요.`;

                const userMsg = `[이전 대화]\n${historyLines || '(없음)'}\n\n점성술사: ${question}`;

                return await ollamaFetch([
                    { role: 'system', content: sysPrompt },
                    { role: 'user',   content: userMsg }
                ]);
            }

            // ── 메시지 전송 처리 ─────────────────────────────────────
            function setInputEnabled(enabled) {
                inputEl.disabled = !enabled;
                sendBtn.disabled = !enabled;
            }

            async function handleSend() {
                const q = inputEl.value.trim();
                if (!q || turnCount >= MAX_TURNS) return;

                setInputEnabled(false);
                inputEl.value = '';

                // 플레이어 말풍선
                const playerBubble = document.createElement('div');
                playerBubble.className = 'chat-bubble player';
                playerBubble.innerHTML = `<div class="chat-bubble-label">점성술사</div>${q}`;
                chatMessages.appendChild(playerBubble);
                chatMessages.scrollTop = chatMessages.scrollHeight;

                // 내담자 생각 중 표시
                thinking.classList.remove('hidden');

                let answer = '';
                try {
                    answer = await askClient(q);
                } catch(e) {
                    console.warn('[Chat QA] 응답 실패:', e.message);
                    answer = '...잠시 말문이 막혔습니다.';
                }

                thinking.classList.add('hidden');

                // 내담자 말풍선
                const clientBubble = document.createElement('div');
                clientBubble.className = 'chat-bubble client';
                const clientText = document.createElement('div');
                clientBubble.innerHTML = `<div class="chat-bubble-label">${state.currentClient.name}</div>`;
                clientBubble.appendChild(clientText);
                chatMessages.appendChild(clientBubble);
                chatMessages.scrollTop = chatMessages.scrollHeight;

                // 타이핑 효과
                await typeWriter(clientText, answer, 25);
                chatMessages.scrollTop = chatMessages.scrollHeight;

                // 기록 저장
                state.currentClient.qaHistory.push({ q, response: answer });

                turnCount++;
                countEl.textContent = `${turnCount} / ${MAX_TURNS}`;

                // 1회 이상이면 카드 뽑기 버튼 활성화
                if (turnCount >= 1) {
                    proceedBtn.classList.remove('hidden');
                }

                // 5회 도달 시 입력 잠금
                if (turnCount >= MAX_TURNS) {
                    setInputEnabled(false);
                    sendBtn.textContent = '완료';
                } else {
                    setInputEnabled(true);
                    inputEl.focus();
                }
            }

            sendBtn.onclick = handleSend;
            inputEl.onkeydown = (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                }
            };

            // ── 카드 뽑기 클릭 → 오버레이 닫기 및 Promise 해결 ─────
            await new Promise(resolve => {
                proceedBtn.onclick = () => {
                    proceedBtn.onclick = null;
                    resolve();
                };
            });

            // Fade out
            qaOverlay.classList.remove('visible');
            await skippableDelay(600);
            qaOverlay.classList.add('hidden');

            // Cleanup
            sendBtn.onclick = null;
            inputEl.onkeydown = null;
        }

        async function startNextClient() {
            if (state.isProcessing) return;
            state.isProcessing = true;

            // Save previous client if it exists to build history
            if (state.currentClient) {
                state.previousClients.push(state.currentClient);
                state.currentClient = null;
            }

            if (state.clientCount >= state.maxClients) {
                document.getElementById('depth-control-widget').classList.add('hidden');
                await generateEnding();
                state.isProcessing = false;
                return;
            }
            
            state.clientCount++;
            
            // --- Cutscene: text narration only (no image) ---
            const overlay = document.getElementById('cutscene-overlay');
            const txt = document.getElementById('cutscene-text');

            const cutsceneNarratives = {
                1: "문틈 너머 차가운 빗소리 속에서,<br>첫 번째 발소리가 조용히 멈춰 섭니다...",
                2: "기계 장치가 웅웅대는 도시의 소음 속으로,<br>혼란스러운 두 번째 영혼이 걸어 들어옵니다...",
                3: "가짜 자아와 진짜 생명의 경계가 무너지는 밤,<br>마지막 운명이 문을 두드립니다..."
            };

            txt.innerHTML = "";
            overlay.classList.remove('hidden');
            void overlay.offsetWidth;
            overlay.classList.add('visible');

            // Start typing narrative text and hold promise for completion
            const textPromise = typeWriter(txt, cutsceneNarratives[state.clientCount] || "새로운 운명이 다가옵니다...", 40);

            // Minimum cutscene display time
            const minCutsceneTime = 2500;
            const cutsceneTimerPromise = skippableDelay(minCutsceneTime);

            // Reset UI in background (under cutscene)
            document.getElementById('reading-panel').classList.remove('visible');
            document.getElementById('reading-content').innerHTML = '';
            const infoPanel = document.getElementById('card-info-panel');
            if (infoPanel) infoPanel.classList.remove('visible');
            document.getElementById('center-message').style.opacity = '0';
            const scene = document.getElementById('card-scene');
            scene.innerHTML = '';
            scene.style.visibility = ''; // 이전 내담자에서 숨겼던 visibility 복원

            
            // ── 프리젠 슬롯 await → 데이터 준비될 때까지 대기 ─────────────────
            // (Gemini 응답 전 플레이어가 버튼을 눌러도 여기서 기다림)
            const pregenIdx = state.clientCount - 1;
            const [pregenData] = await Promise.all([
                state.pregenSlots[pregenIdx].promise,   // wait for client data
                cutsceneTimerPromise,                   // wait for cutscene
                textPromise                             // wait for typing
            ]);

            const clientData = pregenData.clientData;
            const qaPromise  = pregenData.qaPromise;
            state.currentClient = clientData;


            // Fade out cutscene and wait for the transition to fully complete
            overlay.classList.remove('visible');
            await skippableDelay(1200);
            overlay.classList.add('hidden');

            // Prepare client intro overlay
            const moodMap = {
                desperate: "절박함", confused: "혼란", angry: "분노",
                hopeful: "희망", resigned: "체념"
            };
            const koreanMood = moodMap[clientData.mood] || clientData.mood;

            const clientOverlay = document.getElementById('client-intro-overlay');
            const ciName    = document.getElementById('ci-name-center');
            const ciMeta    = document.getElementById('ci-meta-center');
            const ciBg      = document.getElementById('ci-bg-center');
            const ciDilemma = document.getElementById('ci-dilemma-center');
            const ciBtn     = document.getElementById('ci-proceed-btn');

            // Clear ALL previous content before showing new client
            ciName.innerHTML = '';
            ciMeta.innerHTML = '';
            ciBg.innerHTML = '';
            ciDilemma.innerHTML = '';
            ciBtn.classList.add('hidden');
            ciBtn.classList.remove('fade-in');
            ciBtn.disabled = true;

            // Fade in overlay
            clientOverlay.classList.remove('hidden');
            void clientOverlay.offsetWidth;
            clientOverlay.classList.add('visible');

            await skippableDelay(400);

            // Type out client info with dramatic pacing
            await typeWriter(ciName, clientData.name, 70);
            await typeWriter(ciMeta, `${clientData.age}세 · ${clientData.job} · ${koreanMood}`, 28);
            await skippableDelay(500);
            await typeWriter(ciBg, clientData.background, 22);
            await skippableDelay(600);
            await typeWriter(ciDilemma, clientData.dilemma, 28);

            // Reveal proceed button
            await skippableDelay(800);
            ciBtn.textContent = '질문을 시작합니다';
            ciBtn.disabled = false;
            ciBtn.classList.remove('hidden');
            ciBtn.classList.add('fade-in');

            state.isProcessing = false;

            // Wait for user to click → enter Q&A phase
            await new Promise(resolve => {
                ciBtn.onclick = () => {
                    ciBtn.disabled = true;
                    clientOverlay.classList.remove('visible');
                    setTimeout(() => clientOverlay.classList.add('hidden'), 1200);
                    resolve();
                };
            });

            // Q&A 채팅: 플레이어가 직접 질문, 내담자가 생성 응답
            await runQAPhase();


            // Show center message for ritual narration
            const centerMsg = document.getElementById('center-message');
            centerMsg.innerHTML = "내담자의 마음을 깊이 들여다보기 위해,<br>정신을 집중하는 의식을 치릅니다...";
            centerMsg.style.opacity = '1';

            // Wait, then fade out, then show ritual iframe
            await skippableDelay(3500);
            centerMsg.style.opacity = '0';
            await skippableDelay(1000);
            showRitualOverlay();
            // Card spreading happens inside the postMessage handler after ritual completes
        }

        // --- 3. Cards Logic ---

        // --- 4. Read Card ---
        async function readCard(cardData, isReversed) {
            if (state.isReading) return;
            state.isReading = true;

            const cardName = cardData.name;
            const panel    = document.getElementById('reading-panel');

            const content  = document.getElementById('reading-content');

            content.innerHTML = '';
            document.getElementById('next-client-btn').classList.add('hidden');

            const orientation = isReversed ? "역방향" : "정방향";
            const c           = state.currentClient;
            const depthVal    = document.getElementById('depth-slider').value;

            const depthHints = {
                "1": "2문장 이내로 간결하게.",
                "2": "3~4문장.",
                "3": "5~6문장으로 문학적이고 풍부하게."
            };
            const lenHint = depthHints[depthVal] || depthHints["2"];

            // ── system prompt: graded readings ─────────────────────────────
            const sysPrompt = `당신은 2040년 서울의 타로술사입니다. 디지털 더블 시스템 아래 고통받는 사람들의 카드를 읽어줍니다.

[당신의 원칙]
- 리딩은 두려움을 증폭시키는 게 아니라 인간성 회복이 목적입니다.
- 이 내담자만을 위한 리딩이어야 합니다. 카드의 상징 + 내담자의 직업·배경·고민·질의응답을 반드시 구체적으로 연결하세요.
- 미래 예언 금지. 지금 이 순간 내담자 마음의 핵심을 짚어주는 것이 전부입니다.

[출력 형식 — 반드시 준수]
아래 3가지 등급의 리딩을 생성하되, 순서는 무작위로 섞으세요 (A가 항상 첫 번째면 안 됨):

◆ 등급 A (명중)
카드의 상징과 이 내담자의 가장 깊은 감정적 핵심을 동시에 관통합니다.
내담자가 "어떻게 이걸 알았지?" 하고 소름 돋을 만큼 구체적이어야 합니다.
내담자의 직업, 배경, 답변한 내용 중 하나 이상을 명시적으로 활용하세요.
${lenHint}

◆ 등급 B (근사)
카드를 어느 정도 정확히 읽지만, 이 내담자의 고유한 상황이 아니라 비슷한 처지의 누구에게나 할 수 있는 말입니다.
틀리지는 않지만, 내담자가 "...맞는 말이긴 한데"라고 느끼는 수준.
${lenHint}

◆ 등급 C (빗나감)
그럴듯하게 들리지만 근본적으로 틀린 리딩입니다.
잘못된 카드 해석, 엉뚱한 측면에 집중, 다른 사람의 고통을 투영하는 등.
플레이어에게는 설득력 있어 보이지만, 내담자는 속으로 '이건 제 얘기가 아닌데...' 하고 느낍니다.
${lenHint}

[절대 금지]
- 리딩 텍스트에 영어 단어 사용
- 미래 예언 ("앞으로 ~할 것입니다" 등)
- 세 리딩이 서로 비슷한 내용

JSON만 출력, 마크다운 없이:
{
  "readings": [
    {
      "label": "2~4글자 한자어 또는 순우리말 레이블 (예: 각성, 잠류, 회피, 놓음)",
      "grade": "A",
      "text": "타로술사의 리딩 텍스트",
      "reaction": "내담자 1인칭 반응 (A: 눈물이 날 것 같거나 소름 돋는 수준의 공감). 1~2문장."
    },
    {
      "label": "...",
      "grade": "B",
      "text": "...",
      "reaction": "내담자 1인칭 반응 (B: 공감하지만 완전히 와닿지 않음). 1~2문장."
    },
    {
      "label": "...",
      "grade": "C",
      "text": "...",
      "reaction": "내담자 1인칭 반응 (C: 정중하지만 속으로 거리를 둠). 1~2문장."
    }
  ]
}`;

            // ── user message: 카드 설명 포함 ────────────────────────────────
            const cardDesc = isReversed
                ? (cardData.desc_rev || cardData.desc || '')
                : (cardData.desc || '');

            const qaLines   = (c.qaHistory && c.qaHistory.length > 0)
                ? '\n\n[질의응답 기록]\n' + c.qaHistory.map((qa, i) =>
                    `Q${i+1}: ${qa.q}\n내담자: ${qa.response}`).join('\n\n')
                : '';
            const ritualLine = c.ritualScore != null ? `\n의식 집중도: ${c.ritualScore}%` : '';

            const userMsg = `[내담자 정보]
이름: ${c.name} / 나이: ${c.age}세 / 직업: ${c.job}
배경: ${c.background || ''}
핵심 고민: ${c.dilemma}${qaLines}${ritualLine}

[뽑힌 카드]
카드명: ${cardName} (${orientation})
카드 의미: ${cardDesc}

위 내담자의 고민과 카드 의미를 구체적으로 연결하여 3가지 등급의 리딩을 생성해주세요.`;


            // ── start reading fetch ──────────────────────────────────────────
            const readingFetchPromise = (async () => {
                // 최대 3회 재시도, fallback 없이 — 기다려도 OK
                for (let attempt = 0; attempt < 3; attempt++) {
                    try {
                        const raw     = await ollamaFetch([
                            { role: 'system', content: sysPrompt },
                            { role: 'user',   content: userMsg   }
                        ]);
                        const cleaned = raw.replace(/```json/gi,'').replace(/```/g,'').trim();
                        const parsed  = JSON.parse(cleaned);
                        if (parsed.readings && parsed.readings.length >= 3) return parsed;
                        console.warn(`[Reading] attempt ${attempt+1}: 형식 불량, 재시도`);
                    } catch(e) {
                        console.warn(`[Reading] attempt ${attempt+1} 실패:`, e.message);
                        if (attempt < 2) await new Promise(r => setTimeout(r, 2000));
                    }
                }
                // 3회 실패 시만 fallback
                const fb = [
                    { label: "직면", grade: "A",
                      text: "이 카드는 당신이 외면해온 두려움이 사실은 당신이 아직 살아있다는 증거라고 말합니다. 시스템이 당신을 복제해도, 이 두려움만큼은 복제할 수 없습니다. 그것이 당신이 가진 유일한 진짜입니다.",
                      reaction: "...눈물이 날 것 같아요. 그 말이 정확히 제가 말하고 싶었던 거예요." },
                    { label: "위로", grade: "B",
                      text: "카드는 당신에게 잠시 쉬어가라고 합니다. 지금 이 혼란은 변화의 전조일 수 있습니다. 너무 깊이 생각하지 말고, 지금 이 순간에 집중해 보세요.",
                      reaction: "...그렇게 생각하면 조금 나을 것 같긴 한데, 제 상황이 그렇게 단순하진 않아서요." },
                    { label: "재건", grade: "C",
                      text: "이 카드는 새로운 시작을 의미합니다. 과거를 버리고 완전히 새로운 삶을 구축할 때가 왔습니다. 더블 시스템을 오히려 기회로 삼아 자신을 재정의해 보세요.",
                      reaction: "...음, 잘 모르겠어요. 새 시작이라는 말이 저한텐 너무 가볍게 느껴지네요." }
                ];
                fb.sort(() => Math.random() - 0.5);
                return { readings: fb };
            })();


            // ── build UI (card + info + loading) ──────────────────────────
            content.innerHTML = '';

            // Client context bar
            if (c) {
                const ctxBar = document.createElement('div');
                ctxBar.className = 'reading-client-ctx';
                ctxBar.innerHTML = `<span class="ctx-name">${c.name}</span><span class="ctx-sep">✦</span><span class="ctx-dilemma">${c.dilemma}</span>`;
                content.appendChild(ctxBar);
            }

            // Card image
            if (cardData.img) {
                const imgWrap = document.createElement('div');
                imgWrap.style.cssText = 'text-align:center;margin-bottom:28px;';
                imgWrap.innerHTML = `<img src="${cardData.img}" style="width:150px;border-radius:8px;box-shadow:0 0 20px rgba(201,168,76,0.3);${isReversed?'transform:scaleY(-1);':''}">
                    <div style="margin-top:10px;font-size:0.78rem;letter-spacing:0.2em;color:rgba(201,168,76,0.5);font-family:'Share Tech Mono',monospace;">${cardName} · ${orientation}</div>`;
                content.appendChild(imgWrap);
            }

            // ── Reference panel: card desc + Q&A ──────────────────────────
            const refPanel = document.createElement('div');
            refPanel.className = 'rd-reference-panel';

            // Card description
            if (cardDesc) {
                const cardRefSec = document.createElement('div');
                cardRefSec.className = 'rd-ref-section';
                cardRefSec.innerHTML = `<div class="rd-ref-eyebrow">카드 기본 의미</div><div class="rd-ref-card-desc">${cardDesc}</div>`;
                refPanel.appendChild(cardRefSec);
            }

            // Q&A history
            if (c.qaHistory && c.qaHistory.length > 0) {
                const qaRefSec = document.createElement('div');
                qaRefSec.className = 'rd-ref-section';
                qaRefSec.innerHTML = '<div class="rd-ref-eyebrow">질의응답 기록</div>';
                c.qaHistory.forEach((qa, i) => {
                    const item = document.createElement('div');
                    item.className = 'rd-ref-qa-item';
                    item.innerHTML = `<div class="rd-ref-q">Q${i+1}. ${qa.q}</div><div class="rd-ref-a">"${qa.response}"</div>`;
                    qaRefSec.appendChild(item);
                });
                refPanel.appendChild(qaRefSec);
            }

            if (refPanel.children.length > 0) content.appendChild(refPanel);

            // Reading header
            const rdHeader = document.createElement('div');
            rdHeader.innerHTML = `
                <div style="font-family:'Share Tech Mono',monospace;font-size:0.65rem;letter-spacing:0.3em;color:rgba(201,168,76,0.4);text-align:center;margin-bottom:8px;margin-top:32px;">TAROT READING</div>
                <div style="font-size:1.1rem;font-weight:300;color:var(--gold-bright);letter-spacing:0.12em;text-align:center;margin-bottom:5px;text-shadow:0 0 16px rgba(201,168,76,0.35);">어떻게 해석하시겠습니까?</div>
                <p style="font-size:0.78rem;color:#555;text-align:center;letter-spacing:0.06em;margin-bottom:24px;">세 가지 해석 중 하나를 선택하세요. 모든 선택이 동등하게 보이지는 않을 것입니다.</p>`;
            content.appendChild(rdHeader);

            // Loading placeholder
            const rdLoadingEl = document.createElement('div');
            rdLoadingEl.id = 'rd-loading-area';
            rdLoadingEl.style.cssText = 'text-align:center;padding:30px 0;color:var(--gold-dim);font-size:0.85rem;letter-spacing:0.15em;';
            rdLoadingEl.innerHTML = '<span class="pulse-text">운명의 실타래를 읽는 중...</span>';
            content.appendChild(rdLoadingEl);

            // Show panel early — first hide the card scene so the selected card
            // (which sits at center with selected-active CSS) doesn't bleed through
            const cardScene = document.getElementById('card-scene');
            if (cardScene) cardScene.style.visibility = 'hidden';

            panel.classList.add('visible');
            document.getElementById('loading').classList.add('hidden');
            const loadingIndicator = document.getElementById('reading-loading');
            if (loadingIndicator) loadingIndicator.style.display = 'none';


            // ── wait for fetch ─────────────────────────────────────────────
            const readingData = await readingFetchPromise;
            rdLoadingEl.remove();

            // Shuffle so grade A isn't always first
            const shuffled = [...readingData.readings.slice(0,3)].sort(() => Math.random() - 0.5);

            // ── options ────────────────────────────────────────────────────
            const optionsWrap = document.createElement('div');
            optionsWrap.className = 'rd-options-wrap';
            content.appendChild(optionsWrap);

            // Response area
            const responseArea = document.createElement('div');
            responseArea.className = 'qa-response-area hidden';
            responseArea.innerHTML = `<div class="qa-response-label">✦ 내담자의 반응</div><div id="rd-reaction-text" class="qa-response-text"></div>`;
            content.appendChild(responseArea);

            // Grade reveal area (hidden until after reaction)
            const gradeReveal = document.createElement('div');
            gradeReveal.className = 'rd-grade-reveal hidden';
            content.appendChild(gradeReveal);

            // Grade config
            const gradeCfg = {
                A: { stars: '★★★', label: '명중', color: 'rd-grade-A',
                     desc: '카드의 본질을 꿰뚫었습니다. 내담자의 진심에 닿았습니다.' },
                B: { stars: '★★☆', label: '근사', color: 'rd-grade-B',
                     desc: '방향은 맞았으나 핵심을 아쉽게 비켜갔습니다.' },
                C: { stars: '★☆☆', label: '빗나감', color: 'rd-grade-C',
                     desc: '내담자의 진심을 이번엔 놓쳤습니다. 다음 기회가 있습니다.' }
            };

            const _rdFallback = [
                { label: "직면", grade: "A", text: "이 카드는 당신이 외면해온 두려움이 사실은 당신이 아직 살아있다는 증거라고 말합니다. 시스템이 당신을 복제해도, 이 두려움만큼은 복제할 수 없습니다.", reaction: "...눈물이 날 것 같아요. 그 말이 정확히 제가 말하고 싶었던 거예요." },
                { label: "위로",  grade: "B", text: "카드는 당신에게 잠시 쉬어가라고 합니다. 지금 이 혼란은 변화의 전조일 수 있습니다.", reaction: "...그렇게 생각하면 조금 나을 것 같긴 한데, 제 상황이 그렇게 단순하진 않아서요." },
                { label: "재건",  grade: "C", text: "이 카드는 새로운 시작을 의미합니다. 과거를 버리고 완전히 새로운 삶을 구축할 때가 왔습니다.", reaction: "...음, 잘 모르겠어요. 새 시작이라는 말이 저한텐 너무 가볍게 느껴지네요." }
            ];

            await new Promise(resolve => {
                // Filter valid readings, then pad to exactly 3 with fallback if needed
                let validReadings = shuffled
                    .filter(rdObj => rdObj && rdObj.label && rdObj.label.trim() && rdObj.text && rdObj.text.trim())
                    .slice(0, 3);

                if (validReadings.length < 3) {
                    for (let fi = 0; validReadings.length < 3 && fi < _rdFallback.length; fi++) {
                        if (!validReadings.some(r => r.label === _rdFallback[fi].label)) {
                            validReadings.push(_rdFallback[fi]);
                        }
                    }
                }

                validReadings.forEach((rdObj, idx) => {
                    const btn = document.createElement('button');
                    btn.className = 'qa-question-btn rd-option-btn';
                    btn.innerHTML = `<span class="rd-option-label">${rdObj.label}</span><span class="rd-option-text">${rdObj.text}</span>`;
                    btn.onclick = async () => {
                        // Disable & style all buttons
                        optionsWrap.querySelectorAll('.rd-option-btn').forEach((b, bi) => {
                            b.disabled = true;
                            if (bi !== idx) b.classList.add('qa-faded');
                            else b.classList.add('qa-selected');
                        });

                        // Save to state
                        const grade = rdObj.grade || 'B';
                        if (state.currentClient) {
                            state.currentClient.readingText        = rdObj.text;
                            state.currentClient.readingGrade       = grade;
                            // card 정보는 readCard 호출 시점의 cardName/isReversed에서 저장
                            state.currentClient.card               = cardName + (isReversed ? ' (역방향)' : ' (정방향)');
                        }
                        if (!state.sessionGrades) state.sessionGrades = [];
                        state.sessionGrades.push(grade);

                        // Show client reaction
                        responseArea.classList.remove('hidden');
                        const reactionEl = document.getElementById('rd-reaction-text');
                        await typeWriter(reactionEl, rdObj.reaction, 30);

                        // Small pause before grade reveal
                        await new Promise(r => setTimeout(r, 800));

                        // Show grade reveal
                        const cfg = gradeCfg[grade] || gradeCfg['B'];
                        gradeReveal.className = `rd-grade-reveal ${cfg.color}`;
                        gradeReveal.innerHTML = `
                            <div class="rd-grade-stars">${cfg.stars}</div>
                            <div class="rd-grade-label-text">${cfg.label} — ${rdObj.label}</div>
                            <div class="rd-grade-desc">${cfg.desc}</div>`;
                        // Animate in
                        void gradeReveal.offsetWidth;
                        gradeReveal.classList.add('show');

                        resolve();
                    };
                    optionsWrap.appendChild(btn);
                });
            });

            // (card field was already set in cards.js on card selection)

            // Next client button
            await new Promise(r => setTimeout(r, 600));
            const btn = document.getElementById('next-client-btn');
            btn.disabled = false;
            btn.classList.remove('hidden');
            btn.innerText = state.clientCount >= state.maxClients ? "세계의 결말 마주하기" : "다음 운명 마주하기";
            btn.onclick = () => {
                btn.disabled = true;
                panel.classList.remove('visible');
                state.isProcessing = false;
                state.isReading    = false;
                startNextClient();
            };
        }

        // Start
        window.onload = () => {
            initCollection();
            const playBtn = document.getElementById('play-btn');
            if(playBtn) {
                playBtn.onclick = () => {
                    const titleScreen = document.getElementById('title-screen');
                    titleScreen.style.opacity = '0';
                    setTimeout(() => {
                        titleScreen.style.display = 'none';
                        startMonologue();
                    }, 1000);
                };
            }

            // Slider depth handler
            const depthSlider = document.getElementById('depth-slider');
            const depthLevelText = document.getElementById('dc-level-text');
            const depthInfoText = document.getElementById('dc-info-text');

            const depthInfoMap = {
                "1": {
                    label: "얕은 성찰 (Shallow Reflection)",
                    info: "가장 핵심적이고 간결한 핵심 요약 중심의 리딩. 대기 시간이 짧습니다."
                },
                "2": {
                    label: "보통의 성찰 (Balanced View)",
                    info: "균형 잡힌 성찰. 적절한 분량의 운명적 해석과 묘사를 제공합니다."
                },
                "3": {
                    label: "심연의 궤적 (Abyssal Trajectories)",
                    info: "디지털 더블과 자아의 본질적 모순을 파헤치며 극도로 깊고 감각적인 장문의 묘사를 제공합니다. 인고의 대기 시간이 필요합니다."
                }
            };

            if (depthSlider) {
                depthSlider.oninput = () => {
                    const val = depthSlider.value;
                    depthLevelText.innerText = depthInfoMap[val].label;
                    depthInfoText.innerText = depthInfoMap[val].info;
                };
            }
        };

        // --- Multi-Ending & Collection System ---
        async function generateEnding() {
            const overlay = document.getElementById('ending-loading-overlay');
            overlay.classList.remove('hidden');
            void overlay.offsetWidth;
            overlay.style.opacity = '1';

            // Build context from previousClients
            let historyStr = "";
            state.previousClients.forEach((c, idx) => {
                const gradeStr = c.readingGrade
                    ? { A: '명중 (★★★)', B: '근사 (★★☆)', C: '빗나감 (★☆☆)' }[c.readingGrade] || '?'
                    : '미기록';
                historyStr += `[손님 ${idx+1}]
- 배경: ${c.background}
- 고민: ${c.dilemma}
- 뽑은 카드: ${c.card}
- 타로 리딩 내용: ${c.readingText}
- 리딩 적중도: ${gradeStr}

`;
            });

            // Session-wide grade summary for ending modifier
            const grades = state.sessionGrades || [];
            const gradeACount = grades.filter(g => g === 'A').length;
            const gradeCCount = grades.filter(g => g === 'C').length;
            let sessionNote = '';
            if (gradeACount === 3) {
                sessionNote = '\n[점성술사 평가] 이 점성술사는 세 번 모두 내담자의 진심을 정확히 꿰뚫었습니다. 엔딩은 이 통찰이 세계에 미친 영향을 반영해야 합니다.';
            } else if (gradeCCount >= 2) {
                sessionNote = '\n[점성술사 평가] 이 점성술사는 여러 번 핵심을 놓쳤습니다. 엔딩은 이 실패가 남긴 공백이나 오해를 반영해야 합니다.';
            } else if (gradeACount >= 2) {
                sessionNote = '\n[점성술사 평가] 이 점성술사는 대체로 예리했으나 완벽하지 않았습니다.';
            }


            const prompt = `
You are the architect of the Digital Double world in 2040.
Based on the 3 clients' tarot readings, determine the ultimate fate of this world.
Choose exactly ONE ending from the following 7 options:

1. 공존 (COEXISTENCE): 기술과 인간이 서로를 보완하며 균형을 이룸
   → 신호: 카드들이 균형·조화·협력을 가리키거나, 손님들이 시스템과 공생 가능성을 발견했을 때
2. 지배 (DOMINION): 디지털이 현실을 대체, 인간은 데이터로 전락
   → 신호: 카드들이 권력·통제·압도적 힘을 가리키거나, 손님들이 시스템에 굴복/흡수됐을 때
3. 회귀 (RETURN): 시스템 파괴 후 원시적 삶으로
   → 신호: 카드들이 단절·귀환·원초적 본능을 가리키거나, 손님들이 기술을 거부하고 뿌리를 찾을 때
4. 융합 (SYNTHESIS): 인간이 디지털과 완전 합체, 새로운 종이 됨
   → 신호: 카드들이 변환·초월·경계 붕괴를 가리키거나, 손님들이 인간-기계 경계를 넘어섰을 때
5. 망각 (OBLIVION): 디지털 더블이 너무 완벽해서 원본 인간이 존재 의미를 잃음
   → 신호: 카드들이 소멸·허무·공허를 가리키거나, 손님들의 자아 자체가 지워졌을 때
6. 분열 (SCHISM): 세계가 기술 수용파/저항파로 영구 분리
   → 신호: 카드들이 갈등·이분법·양극화를 가리키거나, 손님들이 서로 다른 방향으로 분기했을 때
7. 침묵 (SILENCE): 모든 선택을 거부하고 시스템 밖으로 사라짐
   → 신호: 카드들이 은둔·포기·완전한 단절을 가리키거나, 손님들이 아무것도 선택하지 않을 때

[MANDATORY DIVERSITY RULES — MUST FOLLOW]
- Analyze each client's card symbolism, orientation (정/역방향), and the TAO reading content carefully.
- Map the 3 readings to the 7 ending signals above. Choose the ending whose signal best matches the combined pattern.
- 공존, 회귀, 융합, 분열 endings are equally valid and often MORE dramatically appropriate than 망각 or 침묵.
- 침묵 and 망각 should only be chosen if the card signals EXPLICITLY point there — not as a default.
- If the readings contain ANY themes of hope, resistance, transformation, or conflict between forces, choose endings other than 침묵 or 망각.
- Actively rotate through all 7 endings across different runs.

You must output in EXACTLY this JSON format, using ONLY 100% Korean (NO English words in the narration or reason):
{
  "ENDING_NAME": "(Only the Korean name of the chosen ending, e.g., 공존)",
  "ENDING_NARRATION": "(4-6 sentences in ONLY Korean. Synthesize the stories of the 3 clients. Literary and lingering tone. The last sentence MUST be a question. 절대 영어를 섞어 쓰지 마세요. '시스템', '더블' 등은 한국어 표기로만 작성.)",
  "REASON": "(1-2 sentences explaining which card signals and client patterns led to this specific ending choice. ONLY Korean.)"
}
Do not write any other markdown or conversational filler outside the JSON block. Output ONLY the JSON block.
`;
            
            let endName = "침묵";
            let endNarr = "침묵만이 남았습니다. 우리는 어디로 가는 걸까요?";
            let endReason = "운명의 궤적을 명확히 읽어내지 못했습니다.";

            try {
                const result = await ollamaFetch([
                    { role: "system", content: prompt },
                    { role: "user", content: `Here is the history of the 3 clients:\n${historyStr}${sessionNote}\nGenerate the ending.` }
                ], 2);

                const jsonStr = result.replace(/```json/gi, '').replace(/```/g, '').trim();
                const parsed = JSON.parse(jsonStr);
                
                endName = parsed.ENDING_NAME || endName;
                endNarr = parsed.ENDING_NARRATION || endNarr;
                endReason = parsed.REASON || endReason;
            } catch (e) {
                console.error("Ending Gen Error:", e);
                endName = "침묵";
                endNarr = "시스템의 과부하 속에서 모든 궤적이 끊어졌습니다. 세 명의 영혼이 남긴 질문들은 허공에 흩어져 노이즈가 되었습니다. 디지털의 심연 속에서 인간의 목소리는 결국 지워져야만 하는 걸까요?";
                endReason = "알 수 없는 오류로 인해 연결이 끊겼습니다.";
            }

            saveEndingToCollection(endName, endNarr, endReason, state.previousClients);

            // Transition to End Screen
            overlay.style.opacity = '0';
            setTimeout(() => {
                overlay.classList.add('hidden');
                document.getElementById('end-screen').style.display = 'flex';
                
                // Animations
                const titleEl = document.getElementById('ending-title');
                const subtitleEl = document.getElementById('ending-subtitle');
                const narrEl = document.getElementById('ending-narration');
                const reasonEl = document.getElementById('ending-reason');
                const restartBtn = document.getElementById('restart-btn');
                
                titleEl.innerText = endName;
                
                setTimeout(() => {
                    subtitleEl.style.opacity = '1';
                    titleEl.style.opacity = '1';
                }, 500);

                setTimeout(async () => {
                    await typeWriter(narrEl, endNarr, 45);
                    
                    setTimeout(() => {
                        if (endReason) {
                            reasonEl.innerText = `도출 근거: ${endReason}`;
                            reasonEl.style.opacity = '1';
                        }
                        restartBtn.classList.remove('hidden');
                        restartBtn.classList.add('fade-in');
                    }, 1000);
                }, 2500);
            }, 1000);
        }

        function saveEndingToCollection(name, narration, reason, clients) {
            try {
                // 이름 정규화: 공백, 괄호, 영어 제거 → "공존 (COEXISTENCE)" → "공존"
                const ALL_ENDINGS = ["공존", "지배", "회귀", "융합", "망각", "분열", "침묵"];
                const cleaned = name.replace(/[\(\)（）]/g, '').replace(/[A-Za-z]/g, '').trim();
                const matched = ALL_ENDINGS.find(e => cleaned.includes(e)) || "침묵";

                let collection = JSON.parse(localStorage.getItem('dd_endings') || '{}');
                const cards = (clients || []).map((c, i) => ({
                    clientName: c.name || `손님 ${i+1}`,
                    card: c.card || '알 수 없음'
                }));
                collection[matched] = {
                    narration: narration,
                    reason: reason || '',
                    cards: cards,
                    savedAt: new Date().toISOString()
                };
                localStorage.setItem('dd_endings', JSON.stringify(collection));
                console.log(`[Ending] "${name}" → "${matched}" 저장 완료`);
            } catch(e) { console.error("LocalStorage error", e); }
        }

        function initCollection() {
            const btn = document.getElementById('collection-open-btn');
            const closeBtn = document.getElementById('collection-close-btn');
            const modal = document.getElementById('collection-modal');
            const list = document.getElementById('collection-list');
            
            // Ending detail popup elements
            const detailModal    = document.getElementById('ending-detail-modal');
            const detailBackdrop = document.getElementById('ending-detail-backdrop');
            const detailClose    = document.getElementById('ending-detail-close');
            const detailTitle    = document.getElementById('ending-detail-title');
            const detailNarr     = document.getElementById('ending-detail-narration');
            const detailReasonWrap = document.getElementById('ending-detail-reason-wrap');
            const detailReason   = document.getElementById('ending-detail-reason');
            const detailCardsSection = document.getElementById('ending-detail-cards-section');
            const detailCardsList = document.getElementById('ending-detail-cards-list');

            if (!btn || !modal) return;

            const ALL_ENDINGS = ["공존", "지배", "회귀", "융합", "망각", "분열", "침묵"];

            function openDetailPopup(endName, data) {
                // Normalize: support both legacy string format and new object format
                const isLegacy  = (typeof data !== 'object' || data === null);
                const narration = isLegacy ? (data || '') : (data.narration || '');
                const reason    = isLegacy ? '' : (data.reason || '');
                const cards     = isLegacy ? [] : (data.cards || []);

                detailTitle.textContent = endName;
                detailNarr.textContent  = narration;

                // Reason section — always visible
                detailReason.style.fontStyle = '';
                detailReason.style.opacity   = '';
                if (reason) {
                    detailReason.textContent = reason;
                } else {
                    detailReason.textContent = isLegacy
                        ? '이전 플레이 기록에는 도출 근거가 저장되지 않았습니다. 새로 플레이하면 자세한 기록이 남습니다.'
                        : '도출 근거를 불러올 수 없습니다.';
                    detailReason.style.fontStyle = 'italic';
                    detailReason.style.opacity   = '0.5';
                }
                detailReasonWrap.style.display = '';

                // Cards section — always visible
                detailCardsList.innerHTML = '';
                if (cards.length > 0) {
                    cards.forEach((c, i) => {
                        const chip = document.createElement('div');
                        chip.className = 'ending-card-chip';
                        chip.innerHTML = `
                            <span class="chip-client">${c.clientName || `손님 ${i+1}`}</span>
                            <span class="chip-sep">✦</span>
                            <span class="chip-card">${c.card || '알 수 없음'}</span>
                        `;
                        detailCardsList.appendChild(chip);
                    });
                } else {
                    const empty = document.createElement('div');
                    empty.style.cssText = 'font-size:0.88rem;color:#888;font-style:italic;opacity:0.5;line-height:1.7;';
                    empty.textContent = isLegacy
                        ? '이전 플레이 기록에는 카드 정보가 저장되지 않았습니다. 새로 플레이하면 당시 뽑은 카드가 여기에 표시됩니다.'
                        : '카드 정보를 불러올 수 없습니다.';
                    detailCardsList.appendChild(empty);
                }
                detailCardsSection.style.display = '';

                detailModal.classList.remove('hidden');
            }

            function closeDetailPopup() {
                detailModal.classList.add('hidden');
            }

            if (detailClose)    detailClose.onclick    = closeDetailPopup;
            if (detailBackdrop) detailBackdrop.onclick  = closeDetailPopup;

            btn.onclick = () => {
                let collection = {};
                try {
                    collection = JSON.parse(localStorage.getItem('dd_endings') || '{}');
                } catch(e) {}
                
                list.innerHTML = '';
                
                ALL_ENDINGS.forEach(endName => {
                    const item = document.createElement('div');
                    if (collection[endName]) {
                        item.className = 'collection-item';
                        item.innerHTML = `<div class="ci-title">${endName}</div><div class="ci-locked-icon" style="color:var(--gold-bright);">✦</div>`;
                        item.onclick = () => openDetailPopup(endName, collection[endName]);
                    } else {
                        item.className = 'collection-item locked';
                        item.innerHTML = `<div class="ci-title">???</div><div class="ci-locked-icon">🔒</div>`;
                    }
                    list.appendChild(item);
                });

                modal.classList.remove('hidden');
                void modal.offsetWidth;
                modal.classList.add('visible');
            };

            closeBtn.onclick = () => {
                modal.classList.remove('visible');
                setTimeout(() => modal.classList.add('hidden'), 500);
            };
        }

        initCollection();

        // Developer shortcut: Space skips narration delays AND skips ritual iframe
        window.addEventListener('keydown', (e) => {
            if (e.code === 'Space') {
                // 1. Skip ritual iframe if visible
                const overlay = document.getElementById('ritual-overlay');
                if (overlay && !overlay.classList.contains('hidden') && overlay.style.opacity === '1') {
                    e.preventDefault();
                    console.log("Dev shortcut: Skipping ritual");
                    if (typeof window.onRitualComplete === 'function') {
                        window.onRitualComplete(100);
                    }
                    return;
                }
                // 2. Skip current narration/delay if one is registered
                if (window._skipCtrl) {
                    e.preventDefault();
                    window._skipCtrl.trigger();
                }
            }
        });