// ==UserScript==
// @name         Quiet Test Helper Pro (Anti-Detect)
// @namespace    http://tampermonkey.net/
// @version      2.0
// @description  Автопоиск вопроса, защита от сворачивания и проверки фокуса
// @match        :///*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @connect      generativelanguage.googleapis.com
// ==/UserScript==

(function() {
    'use strict';

    // 🔑 ВСТАВЬ СЮДА СВОЙ API КЛЮЧ
    const API_KEY = ''; 

    // Список моделей Gemini (сначала самые быстрые)
    const MODELS = [
        'gemini-2.0-flash',
        'gemini-2.5-flash',
        'gemini-2.5-pro'
    ];

    // --- 1. МАГИЯ СКРЫТИЯ (ANTI-DETECT) ---
    
    // Блокируем события, которые говорят "я ушел с страницы"
    const blockEvent = (e) => {
        e.stopImmediatePropagation();
        e.stopPropagation();
        // Если это blur, предотвращаем потерю фокуса
        if(e.type === 'blur') return false;
    };

    ['visibilitychange', 'webkitvisibilitychange', 'blur', 'focusout', 'pagehide'].forEach(evt => {
        window.addEventListener(evt, blockEvent, true);
        document.addEventListener(evt, blockEvent, true);
        // Блокируем скролл как способ "проверки активности"
        if(evt === 'scroll') window.addEventListener(evt, blockEvent, true);
    });

    // Принудительно делаем вид, что страница всегда видна
    try {
        Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
        Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true });
        
        // Для старых браузеров
        document.webkitHidden = false;
        document.webkitVisibilityState = 'visible';
    } catch (e) {}

    // --- 2. ИНТЕРФЕЙС ---

    let btn, box, statusDot;
    let isLoading = false;
    let currentQuestionText = "";

    window.addEventListener('DOMContentLoaded', () => {
        // Создаем кнопку
        btn = document.createElement('div');
        btn.id = 'tm-helper-btn';
        btn.textContent = '🤖';
        Object.assign(btn.style, {
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            width: '40px',
            height: '40px',
            borderRadius: '50%',
            background: '#007bff',
            color: 'white',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '20px',
            zIndex: '2147483647',
            cursor: 'pointer',
            boxShadow: '0 2px 10px rgba(0,0,0,0.3)',
            userSelect: 'none'
        });

        // Создаем окно чата
        box = document.createElement('div');
        box.id = 'tm-helper-box';
        Object.assign(box.style, {
            position: 'fixed',
            bottom: '70px',
            right: '20px',
            width: '300px',
            maxHeight: '400px',
            overflowY: 'auto',
            padding: '10px',
            borderRadius: '12px',
            background: 'rgba(30, 30, 30, 0.95)',
            color: '#fff',
            fontSize: '13px',
            lineHeight: '1.4',
            zIndex: '2147483647',
            display: 'none',
            fontFamily: 'sans-serif',
            border: '1px solid #444'
        });

        // Добавляем элементы в DOM
        document.body.appendChild(btn);
        document.body.appendChild(box);

        // Клик по кнопке открывает/закрывает
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (box.style.display === 'none') {
                box.style.display = 'block';
                autoDetectQuestion(); // Пытаемся найти вопрос автоматически
            } else {
                box.style.display = 'none';
            }
        });

        // Клик вне окна закрывает его
        document.addEventListener('click', (e) => {
            if (!box.contains(e.target) && !btn.contains(e.target)) {
                box.style.display = 'none';
            }
        });
        
        // Запрещаем выделение текста внутри нашего окна, чтобы не мешало тесту
        box.addEventListener('mousedown', (e) => e.stopPropagation());
    });

    // --- 3. АВТОПОИСК ВОПРОСА ---

    function autoDetectQuestion() {
        if (currentQuestionText) return; // Уже нашли

        // Ищем наиболее вероятные блоки с вопросом
        const candidates = [
            document.querySelector('h1'),
            document.querySelector('h2'),
            document.querySelector('.question-text'),
            document.querySelector('[class*="question"]'),
            document.querySelector('strong'),
            document.querySelector('p')
        ].filter(el => el && el.innerText.length > 10);

        if (candidates.length > 0) {
            // Берем самый длинный текст из кандидатов
            currentQuestionText = candidates.reduce((a, b) => 
                a.innerText.length > b.innerText.length ? a : b
            ).innerText.trim();
            
            box.innerHTML = `<b>Найден вопрос:</b><br>${currentQuestionText.substring(0, 100)}...<br><br><i>Жми кнопку еще раз для ответа.</i>`;
        } else {
            box.innerHTML = `<i>Вопрос не найден. Напиши его вручную ниже.</i><br><textarea id="manual-input" style="width:100%; margin-top:5px;"></textarea>`;
        }
    }

    // --- 4. ОТПРАВКА ЗАПРОСА ---

    btn.addEventListener('click', async () => {
        if (box.style.display === 'none') return;

        // Получаем текст: либо авто-найденный, либо ручной ввод
        const manualInput = document.getElementById('manual-input');
        const textToSend = manualInput ? (manualInput.value || currentQuestionText) : currentQuestionText;

        if (!textToSend) {
            box.textContent = "Нет текста для отправки.";
            return;
        }

        if (isLoading) return;
        isLoading = true;
        btn.textContent = '⏳';
        box.innerHTML = 'Думаю...';

        await sendRequest(textToSend, 0);
        
        isLoading = false;
        btn.textContent = '🤖';
    });

    const sendRequest = async (text, modelIndex) => {
        if (modelIndex >= MODELS.length) {
            box.textContent = 'Все модели недоступны.';
            return;
        };

        const model = MODELS[modelIndex];
        
        // Формируем промпт для краткого ответа
        const prompt = `Ответь кратко и точно на вопрос теста:\n\n${text}`;

        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }]
                })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                const code = errorData?.error?.code || response.status;
                
                // Если ошибка (не найдено, лимит, перегруз), пробуем следующую модель
                if ([404, 429, 503].includes(code)) {
                    box.textContent = `Модель ${model} занята, пробую следующую...`;
                    setTimeout(() => sendRequest(text, modelIndex + 1), 500);
                } else {
                    box.textContent = `Ошибка: ${code}`;
                }
                return;
            }

            const data = await response.json();
            const answer = data.candidates?.[0]?.content?.parts?.[0]?.text || "Нет ответа";
            
            box.innerHTML = `<b>Ответ:</b><br>${answer.replace(/\n/g, '<br>')}`;
            
        } catch (err) {
            box.textContent = 'Ошибка сети: ' + err.message;
        }
    };

})();
