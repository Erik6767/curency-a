const API_URL = "https://open.er-api.com/v6/latest/USD";

// Элементы интерфейса из презентации
const amountInput = document.getElementById("amount");
const fromSelect = document.getElementById("from");
const toSelect = document.getElementById("to");
const convertBtn = document.getElementById("convert");
const resultEl = document.getElementById("result");
const rateInfoEl = document.getElementById("rateInfo");

// Дополнительные элементы
const swapBtn = document.getElementById("swapBtn");
const compareGrid = document.getElementById("compareGrid");
const historyList = document.getElementById("historyList");
const clearHistoryBtn = document.getElementById("clearHistoryBtn");
const favoritesList = document.getElementById("favoritesList");
const favFromBtn = document.getElementById("favFromBtn");
const favToBtn = document.getElementById("favToBtn");
const chartCanvas = document.getElementById("rateChart");
const chartTitle = document.getElementById("chartTitle");
const chartNote = document.getElementById("chartNote");
const tabBtns = document.querySelectorAll(".tab-btn");

let cachedRates = null;
let selectedDays = 7;

// Загрузка данных из LocalStorage
let historyData = JSON.parse(localStorage.getItem("conv_history")) || [];
let favorites = JSON.parse(localStorage.getItem("conv_favorites")) || ["USD", "EUR", "KGS", "RUB"];

// 1. Получение курсов через API
async function fetchRates() {
  if (cachedRates) return cachedRates;
  const res = await fetch(API_URL);
  if (!res.ok) throw new Error("Ошибка сети при загрузке курсов");
  const data = await res.json();
  cachedRates = data.rates;
  return cachedRates;
}

// 2. Основная функция конвертации
async function handleConvert(saveToHistory = true) {
  const amount = parseFloat(amountInput.value);
  const from = fromSelect.value;
  const to = toSelect.value;

  // Проверка введённых данных
  if (!amount || amount <= 0) {
    resultEl.textContent = "Введите корректную сумму больше 0";
    rateInfoEl.textContent = "";
    return;
  }

  try {
    resultEl.textContent = "Загрузка курса...";
    const rates = await fetchRates();

    // Формула пересчёта через USD из презентации
    const amountInUSD = amount / rates[from];
    const converted = amountInUSD * rates[to];
    const oneUnitRate = (1 / rates[from]) * rates[to];

    const formattedResult = `${amount} ${from} = ${converted.toFixed(2)} ${to}`;
    resultEl.textContent = formattedResult;
    rateInfoEl.textContent = `1 ${from} = ${oneUnitRate.toFixed(4)} ${to}`;

    // Обновляем сравнение валют и график
    renderComparison(amount, from, rates);
    drawChart(from, to, oneUnitRate, selectedDays);

    // Сохраняем в историю
    if (saveToHistory && from !== to) {
      addHistory(formattedResult);
    }
  } catch (error) {
    resultEl.textContent = "Не удалось получить курсы. Проверьте интернет.";
    console.error(error);
  }
}

// 3. Сравнение валют (перевод сразу в несколько валют)
function renderComparison(amount, from, rates) {
  const compareCurrencies = ["USD", "EUR", "KGS", "RUB", "KZT", "CNY"].filter(c => c !== from);
  compareGrid.innerHTML = "";

  compareCurrencies.forEach(code => {
    const amountInUSD = amount / rates[from];
    const value = amountInUSD * rates[code];

    const div = document.createElement("div");
    div.className = "compare-item";
    div.innerHTML = `
      <div class="compare-code">${code}</div>
      <div class="compare-val">${value.toFixed(2)}</div>
    `;
    compareGrid.appendChild(div);
  });
}

// 4. Избранные валюты
function renderFavorites() {
  favoritesList.innerHTML = "";
  favorites.forEach(code => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = code;
    btn.title = "Нажмите, чтобы поставить в целевую валюту";
    btn.onclick = () => {
      toSelect.value = code;
      updateFavStars();
      handleConvert(false);
    };
    favoritesList.appendChild(btn);
  });
  updateFavStars();
}

function toggleFavorite(code) {
  if (favorites.includes(code)) {
    favorites = favorites.filter(c => c !== code);
  } else {
    favorites.push(code);
  }
  localStorage.setItem("conv_favorites", JSON.stringify(favorites));
  renderFavorites();
}

function updateFavStars() {
  favFromBtn.textContent = favorites.includes(fromSelect.value) ? "★" : "☆";
  favToBtn.textContent = favorites.includes(toSelect.value) ? "★" : "☆";
}

// 5. История конвертаций (LocalStorage)
function addHistory(text) {
  const item = {
    id: Date.now(),
    text,
    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  };
  historyData.unshift(item);
  if (historyData.length > 10) historyData.pop();
  localStorage.setItem("conv_history", JSON.stringify(historyData));
  renderHistory();
}

function renderHistory() {
  historyList.innerHTML = "";
  if (historyData.length === 0) {
    historyList.innerHTML = `<li class="small-title">История пока пуста</li>`;
    return;
  }

  historyData.forEach(item => {
    const li = document.createElement("li");
    li.className = "history-item";
    li.innerHTML = `
      <div>
        <strong>${item.text}</strong>
        <span class="history-time">${item.time}</span>
      </div>
      <button type="button" class="del-btn" onclick="deleteHistoryItem(${item.id})">Удалить</button>
    `;
    historyList.appendChild(li);
  });
}

window.deleteHistoryItem = function(id) {
  historyData = historyData.filter(item => item.id !== id);
  localStorage.setItem("conv_history", JSON.stringify(historyData));
  renderHistory();
};

// 6. График курса за 7 или 30 дней (реальные данные по дням)
const HISTORY_URL = "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api";
const historyCache = {};   // уже загруженные дни, чтобы не спрашивать API дважды
let chartRequestId = 0;    // защита от «опоздавших» ответов
let chartState = null;     // данные текущего графика (нужны для подсказки)

const CH_W = 600;          // логические размеры холста
const CH_H = 220;
const PAD = { left: 60, right: 20, top: 20, bottom: 30 };

// Дата ГГГГ-ММ-ДД, сдвинутая на offsetDays дней назад
function dateStr(offsetDays) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - offsetDays);
  return d.toISOString().slice(0, 10);
}

// Курсы всех валют к доллару за один день ("latest" или "2026-12-10")
async function fetchDayRates(version) {
  if (historyCache[version]) return historyCache[version];
  let res;
  try {
    res = await fetch(`${HISTORY_URL}@${version}/v1/currencies/usd.json`);
    if (!res.ok) throw new Error("primary failed");
  } catch (e) {
    // запасной адрес того же API
    res = await fetch(`https://${version}.currency-api.pages.dev/v1/currencies/usd.json`);
    if (!res.ok) throw new Error("no data");
  }
  const data = await res.json();
  historyCache[version] = data.usd;
  return data.usd;
}

// Курс пары from -> to за каждый день периода (запросы идут одновременно)
async function loadHistory(from, to, days) {
  const requests = [];
  for (let i = days - 1; i >= 0; i--) {
    const version = i === 0 ? "latest" : dateStr(i);
    requests.push(
      fetchDayRates(version)
        .then(usd => ({
          date: i === 0 ? dateStr(0) : version,
          value: usd[to.toLowerCase()] / usd[from.toLowerCase()]
        }))
        .catch(() => null)
    );
  }
  const results = await Promise.all(requests);
  return results.filter(r => r && isFinite(r.value));
}

// Сколько знаков после запятой показывать у курса
function rateDigits(v) {
  if (v >= 100) return 2;
  if (v >= 1) return 3;
  return 4;
}

function shortDate(iso) {            // 2026-12-10 -> 10.12
  return `${iso.slice(8)}.${iso.slice(5, 7)}`;
}

// Подготовка холста: чёткая картинка на телефонах (devicePixelRatio)
function prepareCanvas() {
  const dpr = window.devicePixelRatio || 1;
  chartCanvas.width = CH_W * dpr;
  chartCanvas.height = CH_H * dpr;
  const ctx = chartCanvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, CH_W, CH_H);
  return ctx;
}

function showChartMessage(text) {
  const ctx = prepareCanvas();
  ctx.fillStyle = "#64748b";
  ctx.font = "14px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(text, CH_W / 2, CH_H / 2);
}

// Рисуем график; hoverIdx — номер точки под курсором (или null)
function renderChart(hoverIdx = null) {
  if (!chartState) return;
  const { history, from, to } = chartState;
  const ctx = prepareCanvas();
  const values = history.map(p => p.value);
  const min = Math.min(...values) * 0.998;
  const max = Math.max(...values) * 1.002;
  const plotW = CH_W - PAD.left - PAD.right;
  const plotH = CH_H - PAD.top - PAD.bottom;
  const digits = rateDigits(max);

  const xAt = i => PAD.left + (plotW / (values.length - 1)) * i;
  const yAt = v => PAD.top + plotH - ((v - min) / (max - min)) * plotH;

  // сетка и значения слева
  ctx.lineWidth = 1;
  ctx.font = "12px sans-serif";
  ctx.textAlign = "left";
  for (let i = 0; i <= 3; i++) {
    const y = PAD.top + (plotH / 3) * i;
    const val = max - ((max - min) / 3) * i;
    ctx.strokeStyle = "#e2e8f0";
    ctx.beginPath();
    ctx.moveTo(PAD.left, y);
    ctx.lineTo(CH_W - PAD.right, y);
    ctx.stroke();
    ctx.fillStyle = "#64748b";
    ctx.fillText(val.toFixed(digits), 6, y + 4);
  }

  // заливка под линией
  const grad = ctx.createLinearGradient(0, PAD.top, 0, PAD.top + plotH);
  grad.addColorStop(0, "rgba(37, 99, 235, 0.25)");
  grad.addColorStop(1, "rgba(37, 99, 235, 0)");
  ctx.beginPath();
  values.forEach((v, i) => (i === 0 ? ctx.moveTo(xAt(i), yAt(v)) : ctx.lineTo(xAt(i), yAt(v))));
  ctx.lineTo(xAt(values.length - 1), PAD.top + plotH);
  ctx.lineTo(xAt(0), PAD.top + plotH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // линия курса
  ctx.strokeStyle = "#2563eb";
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.beginPath();
  values.forEach((v, i) => (i === 0 ? ctx.moveTo(xAt(i), yAt(v)) : ctx.lineTo(xAt(i), yAt(v))));
  ctx.stroke();

  // подписи дат: начало, середина, конец
  ctx.fillStyle = "#64748b";
  ctx.font = "12px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(shortDate(history[0].date), PAD.left, CH_H - 8);
  ctx.textAlign = "center";
  const mid = Math.floor(values.length / 2);
  ctx.fillText(shortDate(history[mid].date), xAt(mid), CH_H - 8);
  ctx.textAlign = "right";
  ctx.fillText("Сегодня", CH_W - PAD.right, CH_H - 8);

  // точка и подсказка под курсором
  if (hoverIdx !== null) {
    const x = xAt(hoverIdx);
    const y = yAt(values[hoverIdx]);

    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x, PAD.top);
    ctx.lineTo(x, PAD.top + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const label1 = shortDate(history[hoverIdx].date);
    const label2 = `1 ${from} = ${values[hoverIdx].toFixed(digits)} ${to}`;
    ctx.font = "12px sans-serif";
    const boxW = Math.max(ctx.measureText(label1).width, ctx.measureText(label2).width) + 20;
    const boxH = 40;
    let bx = x - boxW / 2;
    bx = Math.max(PAD.left, Math.min(bx, CH_W - PAD.right - boxW));
    const by = y - boxH - 12 < PAD.top ? y + 12 : y - boxH - 12;

    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 8);
    ctx.fill();
    ctx.fillStyle = "#cbd5e1";
    ctx.textAlign = "left";
    ctx.fillText(label1, bx + 10, by + 16);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label2, bx + 10, by + 32);
  }
}

// Главная функция: загрузить данные и нарисовать график
async function drawChart(from, to, currentRate, days) {
  const myId = ++chartRequestId;
  chartTitle.textContent = `Изменение курса ${from} → ${to} за ${days} дней`;
  chartNote.textContent = "";
  chartState = null;
  showChartMessage("Загрузка графика...");

  const history = await loadHistory(from, to, days);
  if (myId !== chartRequestId) return;   // пользователь уже выбрал другую пару

  if (history.length < 2) {
    showChartMessage("Не удалось загрузить историю курса");
    return;
  }

  chartState = { history, from, to };
  renderChart();
  chartNote.textContent = "Данные: архив ежедневных курсов (currency-api). Наведите на график, чтобы увидеть значение.";
}

// Подсказка при наведении мыши или касании
function onChartPointer(e) {
  if (!chartState) return;
  const rect = chartCanvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * (CH_W / rect.width);
  const n = chartState.history.length;
  const plotW = CH_W - PAD.left - PAD.right;
  let idx = Math.round(((x - PAD.left) / plotW) * (n - 1));
  idx = Math.max(0, Math.min(n - 1, idx));
  renderChart(idx);
}
chartCanvas.addEventListener("pointermove", onChartPointer);
chartCanvas.addEventListener("pointerdown", onChartPointer);
chartCanvas.addEventListener("pointerleave", () => renderChart());

// События
convertBtn.addEventListener("click", () => handleConvert(true));
amountInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") handleConvert(true);
});

swapBtn.addEventListener("click", () => {
  const temp = fromSelect.value;
  fromSelect.value = toSelect.value;
  toSelect.value = temp;
  updateFavStars();
  handleConvert(false);
});

fromSelect.addEventListener("change", () => {
  updateFavStars();
  handleConvert(false);
});

toSelect.addEventListener("change", () => {
  updateFavStars();
  handleConvert(false);
});

favFromBtn.addEventListener("click", () => toggleFavorite(fromSelect.value));
favToBtn.addEventListener("click", () => toggleFavorite(toSelect.value));

clearHistoryBtn.addEventListener("click", () => {
  historyData = [];
  localStorage.removeItem("conv_history");
  renderHistory();
});

tabBtns.forEach(btn => {
  btn.addEventListener("click", () => {
    tabBtns.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    selectedDays = parseInt(btn.dataset.days, 10);
    handleConvert(false);
  });
});

// Первый запуск при открытии страницы
renderFavorites();
renderHistory();
handleConvert(false);
