function initCards() {
            const scene = document.getElementById('card-scene');
            scene.innerHTML = '';
            state.cards = [];
            
            const radius = window.innerHeight * 0.9;
            const cy = window.innerHeight * 1.1;
            const startAngle = -35;
            const endAngle = 35;

            // Generate shuffled indices for random card mapping
            const shuffledIndices = Array.from({length: 22}, (_, i) => i);
            for (let i = shuffledIndices.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffledIndices[i], shuffledIndices[j]] = [shuffledIndices[j], shuffledIndices[i]];
            }

            for (let i = 0; i < 22; i++) {
                const card = document.createElement('div');
                card.className = 'card';
                
                const t = i / 21;
                const angle = startAngle + (endAngle - startAngle) * t;
                const rad = angle * Math.PI / 180;
                const tx = radius * Math.sin(rad);
                const ty = -radius * Math.cos(rad) + (cy - window.innerHeight / 2) + 70;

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

                const actualTarotIdx = shuffledIndices[i];
                card.onclick = () => selectCard(card, actualTarotIdx);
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
            document.getElementById('depth-control-widget').classList.add('hidden');
            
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
            
            // ── 카드 즉시 저장: readCard 완료 여부와 무관하게 항상 정확한 카드명 기록 ──
            if (state.currentClient) {
                state.currentClient.card = `${cardData.name} ${isReversed ? '(역방향)' : '(정방향)'}`;
            }
            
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
                <div class="ci-desc">${isReversed && cardData.desc_rev ? cardData.desc_rev : cardData.desc}</div>
                <div id="reading-loading" style="margin-top: 25px; font-size: 0.9rem; color: var(--gold-bright); animation: pulse 1.5s infinite; letter-spacing: 0.15em; text-align: center; border-top: 1px dashed rgba(201, 168, 76, 0.25); padding-top: 18px; font-family: 'HeirOfLight', serif; white-space: nowrap;">
                    운명의 심연 속에서 해답을 읽는 중...
                </div>
            `;
            cardInfoPanel.classList.add('visible');
            
            // Start reading immediately in the background
            readCard(cardData, isReversed);
        }

