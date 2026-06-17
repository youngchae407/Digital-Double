import re

with open("/Users/seoyoungchae/Desktop/한예종 2026 3학년/인터랙션 융합/DD/v1/index.html", "r") as f:
    content = f.read()

idx = content.find("        async function startNextClient() {")
if idx != -1:
    head = content[:idx]
    tail = """        async function startNextClient() {
            if (state.clientCount >= state.maxClients) {
                document.getElementById('end-screen').style.display = 'flex';
                return;
            }
            
            state.clientCount++;
            state.isProcessing = true;
            
            // Reset UI
            document.getElementById('left-panel').classList.add('visible');
            document.getElementById('client-content').classList.add('hidden');
            
            const loadingText = document.getElementById('client-loading');
            loadingText.innerHTML = "어둠 속에서 새로운 내담자가 다가옵니다.<br><br>잠시 그의 발소리에 귀 기울여 봅시다...";
            loadingText.classList.remove('hidden');
            
            document.getElementById('reading-panel').classList.remove('visible');
            const infoPanel = document.getElementById('card-info-panel');
            if (infoPanel) infoPanel.classList.remove('visible');
            
            document.getElementById('center-message').style.opacity = '0';
            
            const scene = document.getElementById('card-scene');
            scene.innerHTML = '';
            
            const prompt = `
You are a storyteller for a game set in 2040 Seoul.
Every citizen has a secret AI digital double operated by the government. 
Create a visitor who comes to a tarot reader with a dilemma caused by this world.

Output in this exact JSON format:
{
  "name": "한국인 이름",
  "age": 28,
  "job": "직업",
  "background": "2~3문장. 이 인물의 삶과 디지털 더블과의 관계. 문맥이 자연스럽고 서정적인 톤으로 작성.",
  "dilemma": "1~2문장. 지금 이 인물이 겪고 있는 구체적이고 깊이 있는 갈등. 문맥이 매끄럽고 운명적인 톤으로 작성.",
  "mood": "desperate / confused / angry / hopeful / resigned 중 하나"
}
JSON만 출력. 다른 텍스트 없음.`;

            let clientData;
            try {
                const content = await ollamaFetch([
                    { role: "system", content: prompt },
                    { role: "user", content: "새로운 손님을 만들어줘. 이전 손님과 다른 직업과 배경으로." }
                ]);
                clientData = JSON.parse(content.replace(/```json/g, '').replace(/```/g, '').trim());
            } catch (e) {
                console.error("Client API Error:", e);
                clientData = {
                    name: "이름 없는 내담자", age: 30, job: "신원 미상",
                    background: "시스템 오류로 인해 데이터 궤적이 희미합니다. 디지털 더블의 간섭일지도 모릅니다.",
                    dilemma: "기계 속의 내가 진짜인지, 살과 뼈를 가진 내가 진짜인지 혼란스럽습니다.", mood: "confused"
                };
            }

            state.currentClient = clientData;
            
            // Display Client
            document.getElementById('client-loading').classList.add('hidden');
            document.getElementById('client-content').classList.remove('hidden');
            
            const moodMap = {
                desperate: "절박함",
                confused: "혼란",
                angry: "분노",
                hopeful: "희망",
                resigned: "체념"
            };
            const koreanMood = moodMap[clientData.mood] || clientData.mood;
            
            await typeWriter(document.getElementById('c-name'), clientData.name);
            await typeWriter(document.getElementById('c-meta'), `${clientData.age}세, ${clientData.job} — [상태: ${koreanMood}]`);
            await typeWriter(document.getElementById('c-bg'), clientData.background);
            await typeWriter(document.getElementById('c-dilemma'), clientData.dilemma);

            state.isProcessing = false;
            
            // Show Narrator Message Before Cards
            const centerMsg = document.getElementById('center-message');
            centerMsg.innerHTML = "엉킨 실타래 같은 운명을 마주하기 위해,<br>카드를 펼쳐냅니다...";
            centerMsg.style.opacity = '1';

            // Show Cards
            initCards();
            setTimeout(() => {
                centerMsg.style.opacity = '0';
                setTimeout(() => {
                    centerMsg.innerHTML = "당신의 손끝이 머무는, 가장 이끌리는 카드 한 장을 선택하십시오.";
                    centerMsg.style.opacity = '1';
                    spreadCards();
                }, 1000);
            }, 3000);
        }

        // --- 3. Cards Logic ---
        function initCards() {
            const scene = document.getElementById('card-scene');
            scene.innerHTML = '';
            state.cards = [];
            
            const radius = window.innerHeight * 0.9;
            const cy = window.innerHeight * 1.1;
            const startAngle = -35;
            const endAngle = 35;

            for (let i = 0; i < 22; i++) {
                const card = document.createElement('div');
                card.className = 'card';
                
                const t = i / 21;
                const angle = startAngle + (endAngle - startAngle) * t;
                const rad = angle * Math.PI / 180;
                const tx = radius * Math.sin(rad);
                const ty = -radius * Math.cos(rad) + (cy - window.innerHeight / 2);

                card.style.setProperty('--tx', `${tx}px`);
                card.style.setProperty('--ty', `${ty}px`);
                card.style.setProperty('--rot', `${angle}deg`);

                card.style.transform = `translate(0px, 500px) rotate(0deg)`;
                card.style.opacity = '0';

                card.innerHTML = `
                    <div class="card-inner">
                        <div class="card-face card-back"></div>
                        <div class="card-face card-front"></div>
                    </div>
                `;
                scene.appendChild(card);
                state.cards.push({ el: card, idx: i });

                card.onclick = () => selectCard(card, i);
            }
        }

        function spreadCards() {
            state.cards.forEach((c, i) => {
                setTimeout(() => {
                    c.el.classList.add('pickable');
                    c.el.style.opacity = '1';
                    c.el.style.transform = `translate(var(--tx), var(--ty)) rotate(var(--rot))`;
                }, i * 30);
            });
        }

        async function selectCard(cardEl, idx) {
            if (state.isProcessing) return;
            state.isProcessing = true;
            
            document.getElementById('center-message').style.opacity = '0';
            
            // Hide other cards
            state.cards.forEach(c => {
                c.el.classList.remove('pickable');
                if (c.el !== cardEl) {
                    c.el.style.opacity = '0';
                    c.el.style.pointerEvents = 'none';
                }
            });

            // Move chosen to center-left
            cardEl.style.transform = '';
            cardEl.style.opacity = '';
            cardEl.classList.add('selected-active');
            
            await new Promise(r => setTimeout(r, 800));

            // Set Data
            const cardData = TAROT_DATA[idx];
            const isReversed = Math.random() < 0.3;
            
            const front = cardEl.querySelector('.card-front');
            if (cardData.img) {
                front.innerHTML = `<img src="${cardData.img}" class="${isReversed ? 'reversed' : ''}">`;
            } else {
                front.innerHTML = `<div class="no-img"><div class="card-roman">${cardData.roman}</div><div class="card-name">${cardData.name}<br>${isReversed ? '(역방향)' : ''}</div></div>`;
            }

            // Flip
            cardEl.classList.add('flipped');
            
            // Show Card Info Panel
            const cardInfoPanel = document.getElementById('card-info-panel');
            cardInfoPanel.innerHTML = `
                <div class="ci-roman">${cardData.roman}</div>
                <div class="ci-name">${cardData.name}</div>
                <div class="ci-orientation">${isReversed ? '▼ 역방향 (Reversed)' : '▲ 정방향 (Upright)'}</div>
                <div class="ci-desc">${cardData.desc}</div>
                <div id="reading-loading" style="margin-top: 25px; font-size: 0.9rem; color: var(--gold-bright); animation: pulse 1.5s infinite; letter-spacing: 0.15em; text-align: center; border-top: 1px dashed rgba(201, 168, 76, 0.25); padding-top: 18px; font-family: 'Noto Serif KR', serif;">
                    운명의 심연 속에서 해답을 읽는 중...
                </div>
            `;
            cardInfoPanel.classList.add('visible');
            
            setTimeout(() => {
                const btn = document.createElement('button');
                btn.innerText = "운명 엿보기";
                btn.style.marginTop = "25px";
                btn.onclick = () => readCard(cardData, isReversed);
                cardInfoPanel.appendChild(btn);
            }, 1500);
        }

        // --- 4. Read Card ---
        async function readCard(cardData, isReversed) {
            const cardName = cardData.name;
            const cardDesc = cardData.desc;
            
            const panel = document.getElementById('reading-panel');
            const content = document.getElementById('reading-content');
            
            panel.classList.add('visible');
            document.getElementById('loading').classList.remove('hidden');
            content.innerHTML = '';
            document.getElementById('next-client-btn').classList.add('hidden');
            
            // 1. Show the card image in the reading panel
            if (cardData.img) {
                const imgWrap = document.createElement('div');
                imgWrap.style.textAlign = 'center';
                imgWrap.style.marginBottom = '40px';
                imgWrap.innerHTML = `<img src="${cardData.img}" style="width: 160px; border-radius: 8px; box-shadow: 0 0 20px rgba(201,168,76,0.3); ${isReversed ? 'transform: scaleY(-1);' : ''}">`;
                content.appendChild(imgWrap);
            }

            const c = state.currentClient;
            const orientation = isReversed ? "역방향" : "정방향";

            const prompt = `
You are a mystical tarot reader in 2040 Seoul.
You specialize in reading cards for people affected by the Digital Double system.

당신은 한국어로 답변합니다. 깊이 있고 신비로우며 감성적인 어조(윤문된 톤)를 사용하세요.
답변은 반드시 아래 형식으로:

[카드의 메시지]
이 카드가 손님의 상황에 전하는 운명적 조언과 경고. 2~3문장. 디지털 더블 세계관의 모순과 인간적인 갈등을 엮어 문학적이고 자연스럽게 해석.

[지금 보이는 것]
손님 앞에 펼쳐질 디지털 심연과 현실이 뒤엉킨 구체적인 환영. 3~4문장. 영화 속 한 장면처럼 감각적이고 아름답게 묘사.

[점성술사의 말]
플레이어(점성술사)가 나직한 목소리로 손님에게 건네는 한 마디. 1문장. 여운과 울림이 남는 대사 형식.
`;
            const userMsg = `손님 정보: ${c.name}, ${c.age}세, ${c.job}\n고민: ${c.dilemma}\n뽑힌 카드: ${cardName} (${orientation})`;

            let readingText = "";
            const fetchStartTime = Date.now();
            try {
                readingText = await ollamaFetch([
                    { role: "system", content: prompt },
                    { role: "user", content: userMsg }
                ]);
            } catch (e) {
                console.error("Reading Error", e);
                readingText = "[카드의 메시지]\n운명의 실타래가 너무 엉켜 있어 카드가 말을 아끼고 있습니다...\n\n[지금 보이는 것]\n차가운 네온 빛의 침묵만이 노이즈처럼 흐르고 있습니다.\n\n[점성술사의 말]\n때로는 깊은 침묵 속에서 비로소 들리는 진실도 있는 법입니다.";
            }

            const elapsed = Date.now() - fetchStartTime;
            if (elapsed < 4000) {
                await new Promise(r => setTimeout(r, 4000 - elapsed));
            }

            document.getElementById('loading').classList.add('hidden');
            const loadingIndicator = document.getElementById('reading-loading');
            if (loadingIndicator) loadingIndicator.style.display = 'none';

            // Parse and display
            const getSection = (tag) => {
                const cleanText = readingText.replace(/\*\*/g, '').replace(/#+ /g, '');
                const flexTag = tag.replace('메시지', '메[시세]지');
                const regex = new RegExp(`\\[${flexTag}\\]([\\s\\S]*?)(?=\\[|$)`, 'i');
                const match = cleanText.match(regex);
                return match ? match[1].trim() : "";
            };

            const msg = getSection("카드의 메시지");
            const scene = getSection("지금 보이는 것");
            const speech = getSection("점성술사의 말");

            const appendSection = async (title, text, isSpeech = false) => {
                if (!text) return;
                const div = document.createElement('div');
                div.className = 'reading-section';
                if(!isSpeech) {
                    div.innerHTML = `<div class="reading-tag">${title}</div><div class="reading-text"></div>`;
                    content.appendChild(div);
                    await typeWriter(div.querySelector('.reading-text'), text, 20);
                } else {
                    div.className = 'reading-speech';
                    content.appendChild(div);
                    await typeWriter(div, `"${text}"`, 40);
                }
            };

            if (!msg && !scene && !speech) {
                await appendSection("운명의 해석 (Tarot Reading)", readingText);
            } else {
                await appendSection("운명의 메시지 (TAROT'S MESSAGE)", msg);
                await appendSection("투영된 비전 (VISION OF DESTINY)", scene);
                await appendSection("점성술사의 조언", speech, true);
            }
            
            const btn = document.getElementById('next-client-btn');
            btn.classList.remove('hidden');
            btn.onclick = () => {
                panel.classList.remove('visible');
                startNextClient();
            };
        }

        // Start
        window.onload = () => {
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
        };
    </script>
</body>
</html>
"""
    with open("/Users/seoyoungchae/Desktop/한예종 2026 3학년/인터랙션 융합/DD/v1/index.html", "w") as f:
        f.write(head + tail)
        print("Success")
else:
    print("Failed to find replacement target.")
