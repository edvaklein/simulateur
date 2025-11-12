// Service Worker
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(()=>{});
}

let mainChart = null;
let projectionChart = null;
let lastCostAnnual = 0, lastMarginUnit = 0, lastClients = 0, lastSeuil = 0, lastRevenue = 25;

document.addEventListener('DOMContentLoaded', () => {
  const darkToggle = document.getElementById('darkToggle');
  if (darkToggle) {
    darkToggle.addEventListener('change', function() {
      document.body.classList.toggle('dark-mode', this.checked);
      if (mainChart) createMainChart(lastCostAnnual, lastMarginUnit, lastClients, lastSeuil);
      if (projectionChart) updateProjection();
    });
  }

  const btn = document.getElementById('btnCalculate');
  if (btn) {
  btn.addEventListener('click', () => {
    const cost = parseFloat(document.getElementById('cost').value);
    const revenue = parseFloat(document.getElementById('revenue').value);
    const clients = parseInt(document.getElementById('clients').value);
    const totalClients = parseInt(document.getElementById('totalClients').value);

    if (isNaN(cost) || isNaN(revenue) || isNaN(clients)) return alert("Valeurs invalides");
    if (cost < 0 || revenue <= 0 || clients < 1) return alert("Valeurs non autorisées");

    const PURCHASE_PRICE = 7;
    const marginUnit = (revenue - PURCHASE_PRICE) * 12; // €/an par client
    const costAnnual = cost * 12;
    const marginTotal = marginUnit * clients;
    const seuil = Math.ceil(costAnnual / marginUnit);

    lastCostAnnual = costAnnual; 
    lastMarginUnit = marginUnit; 
    lastClients = clients; 
    lastSeuil = seuil; 
    lastRevenue = revenue;

    // Indicators
    setTextAndPulse('valCost', fmtMoney(costAnnual));
    setTextAndPulse('valMargin', fmtMoney(marginTotal));
    setTextAndPulse('valBreakEven', `${seuil} clients`);

    const extra = clients > seuil ? (clients - seuil) * marginUnit : 0;
    const extraBox = document.getElementById('extraRevenueBox');
    extraBox.style.display = extra > 0 ? 'block' : 'none';
    if (extra > 0) setTextAndPulse('valExtraRevenue', fmtMoney(extra));

    // Percent of park
    const percentBox = document.getElementById('percentBox');
    if (!isNaN(totalClients) && totalClients > 0) {
      const pct = Math.min(100, Math.max(0, (seuil / totalClients) * 100));
      setTextAndPulse('valPercent', pct.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %');
      const bar = document.getElementById('percentBar'); 
      bar.style.width = pct + '%'; 
      pulseElement(bar);
      percentBox.style.display = 'block';
    } else {
      percentBox.style.display = 'none';
    }

    // Ratios
    const marginPct = ((revenue - PURCHASE_PRICE) / revenue) * 100;
    setRatio('ratioMarginPct', marginPct, '%', v=>v>=60? 'good' : v>=40? 'mid':'bad');

    const roi = ((marginTotal - costAnnual) / costAnnual) * 100;
    setRatio('ratioROI', roi, '%', v=>v>=50? 'good' : v>=0? 'mid':'bad');

    const amortMonths = marginTotal>0 ? (12 / (marginTotal / costAnnual)) : Infinity;
    const amortText = (!isFinite(amortMonths) || amortMonths<=0) ? '—' : amortMonths.toLocaleString('fr-FR',{maximumFractionDigits:1})+' mois';
    setText('ratioAmort', amortText);

    // Analyse
    const analysis = document.getElementById('analysisBox');
    const analysisText = document.getElementById('analysisText');
    if (clients < seuil) {
      analysis.className = 'analysis-box analysis-bad';
      const delta = Math.max(0, seuil - clients);
      analysisText.innerHTML = `Le modèle n’est pas encore à l’équilibre (il manque <strong>${delta}</strong> client(s)). Une hausse de <strong>${pctPointGain(totalClients, delta)} %</strong> du parc permettrait d’atteindre le point mort.`;
    } else if (clients === seuil) {
      analysis.className = 'analysis-box analysis-mid';
      analysisText.innerHTML = `Vous atteignez le point mort. Désormais, chaque client supplémentaire crée une marge nette de <strong>${fmtMoney(marginUnit)}</strong>/an.`;
    } else {
      analysis.className = 'analysis-box analysis-good';
      analysisText.innerHTML = `Modèle excédentaire : vous créez <strong>${fmtMoney(extra)}</strong> au-delà du seuil. Chaque client additionnel ajoute <strong>${fmtMoney(marginUnit)}</strong>/an.`;
    }

    // ➕ Afficher les graphiques une fois le calcul effectué
    document.getElementById('mainChartWrapper').style.display = 'block';
    document.getElementById('projectionChartWrapper').style.display = 'block';

    // Charts
    createMainChart(costAnnual, marginUnit, clients, seuil);
    createProjection();
    updateProjection();

    // Sovereignty index
    updateSovereigntyIndex();
  });
}


  // growth radio handlers
  document.querySelectorAll('input[name="growth"]').forEach(r => {
    r.addEventListener('change', () => updateProjection());
  });

  // Export PDF button
  const btnExport = document.getElementById('btnExportPDF');
  if (btnExport) {
    btnExport.addEventListener('click', async () => {
      await exportPDF();
      showToast();
    });
  }

  // Initialize sovereignty once on load with defaults
  updateSovereigntyIndex();
});

// Helpers
function setTextAndPulse(id, text){ const el = document.getElementById(id); if(!el) return; el.textContent = text; pulseElement(el); }
function setText(id, text){ const el = document.getElementById(id); if(!el) return; el.textContent = text; }
function pulseElement(el){ el.classList.remove('value-pulse'); void el.offsetWidth; el.classList.add('value-pulse'); setTimeout(()=>el.classList.remove('value-pulse'), 1000); }
function fmtMoney(v){ return Math.round(v).toLocaleString('fr-FR') + ' €'; }
function pctPointGain(total, delta){ if(!total || total<=0) return '—'; return (delta/total*100).toLocaleString('fr-FR',{maximumFractionDigits:1}); }

function setRatio(id, val, suffix, colorRule){
  const el = document.getElementById(id);
  if(!el) return;
  const cls = colorRule(val);
  el.className = 'ratio-value ratio-' + cls;
  const value = isFinite(val) ? val.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + (suffix||'') : '—';
  el.textContent = value;
  pulseElement(el);
}

function setChartBackground(ctx, isDark) {
  const { width, height } = ctx.canvas;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = isDark ? '#1e1e1e' : '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function chartColors(){
  const isDark = document.body.classList.contains('dark-mode');
  return isDark ? {
    text: '#f8f8f8', grid: 'rgba(255,255,255,0.15)',
    marginLine: '#4fa3ff', marginFill: 'rgba(79,163,255,0.25)', costLine: '#ff7675',
    projLine: '#5dade2', goalLine: '#2ecc71'
  } : {
    text: '#2c3e50', grid: 'rgba(0,0,0,0.1)',
    marginLine: '#2980b9', marginFill: 'rgba(41,128,185,0.15)', costLine: '#e74c3c',
    projLine: '#2980b9', goalLine: '#27ae60'
  };
}

// Main chart
function createMainChart(costAnnual, marginUnit, clients, seuil){
  if (mainChart) mainChart.destroy();
  const ctx = document.getElementById('mainChart');
  const labels = Array.from({ length: Math.max(clients + 20, seuil + 30, 50) }, (_, i) => i + 1);
  const dataMargin = labels.map(i => marginUnit * i);
  const dataCost = labels.map(() => costAnnual);
  const c = chartColors();
  const bgPlugin = { id: 'bg', beforeDraw: chart => setChartBackground(chart.ctx, document.body.classList.contains('dark-mode')) };

  mainChart = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets: [
      { label: 'Marge cumulée (€)', data: dataMargin, borderColor: c.marginLine, backgroundColor: c.marginFill, fill: true, tension: 0.4, borderWidth: 2.5, pointRadius: 0 },
      { label: 'Coût annuel (€)', data: dataCost, borderColor: c.costLine, borderDash: [8,4], fill: false, borderWidth: 2.5, pointRadius: 0 }
    ]},
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { color: c.text, usePointStyle: true } } },
      scales: {
        x: { title: { display: true, text: 'Nombre de clients équipés', color: c.text }, ticks: { color: c.text }, grid: { color: c.grid } },
        y: { beginAtZero: true, title: { display: true, text: 'Montant (€)', color: c.text }, ticks: { color: c.text, callback:v=>v.toLocaleString('fr-FR')+' €' }, grid: { color: c.grid } }
      }
    },
    plugins: [bgPlugin]
  });
}

// Projection chart (12 months)
function createProjection(){
  if (projectionChart) projectionChart.destroy();
  const ctx = document.getElementById('projectionChart');
  const c = chartColors();
  const bgPlugin = { id: 'bgp', beforeDraw: chart => setChartBackground(chart.ctx, document.body.classList.contains('dark-mode')) };
  projectionChart = new Chart(ctx, {
    type: 'line',
    data: { labels: Array.from({length:12},(_,i)=>'M'+(i+1)), datasets: [
      { label: 'Marge cumulée projetée (€)', data: [], borderColor: c.projLine, backgroundColor: 'rgba(0,0,0,0)', fill: false, tension: 0.3, borderWidth: 2.5, pointRadius: 0 },
      { label: 'Coût annuel (€)', data: [], borderColor: c.costLine, borderDash: [8,4], fill: false, borderWidth: 2.0, pointRadius: 0 },
      { label: 'Objectif recommandé (+15/mois)', data: [], borderColor: c.goalLine, borderDash: [2,2], fill: false, borderWidth: 2.0, pointRadius: 0 }
    ]},
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { color: c.text, usePointStyle: true } },
        tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${Math.round(ctx.parsed.y).toLocaleString('fr-FR')} €` } }
      },
      scales: {
        x: { ticks: { color: c.text }, grid: { color: c.grid } },
        y: { beginAtZero: true, ticks: { color: c.text, callback:v=>v.toLocaleString('fr-FR')+' €' }, grid: { color: c.grid } }
      }
    },
    plugins: [bgPlugin]
  });
}

function updateProjection(){
  if (!projectionChart) return;
  const revenue = lastRevenue;
  const PURCHASE_PRICE = 7;
  const monthlyUnit = (revenue - PURCHASE_PRICE); // €/mois par client
  const growth = parseInt(document.querySelector('input[name="growth"]:checked').value);
  const startClients = lastClients || 0;
  const costAnnual = lastCostAnnual || 0;

  const months = 12;
  let labels = Array.from({length:months},(_,i)=>'M'+(i+1));
  let cumulative = []; let cum = 0;
  for (let m=1; m<=months; m++){
    const clientsM = startClients + growth*m;
    const marginMonth = monthlyUnit * clientsM;
    cum += marginMonth;
    cumulative.push(cum);
  }

  // Recommended goal +15 clients/month
  let cumulativeGoal = []; let cumG = 0;
  for (let m=1; m<=months; m++){
    const clientsM = startClients + 15*m;
    const marginMonth = monthlyUnit * clientsM;
    cumG += marginMonth;
    cumulativeGoal.push(cumG);
  }

  const c = chartColors();
  projectionChart.data.labels = labels;
  projectionChart.data.datasets[0].data = cumulative;
  projectionChart.data.datasets[0].borderColor = c.projLine;
  projectionChart.data.datasets[1].data = Array(months).fill(costAnnual);
  projectionChart.data.datasets[1].borderColor = c.costLine;
  projectionChart.data.datasets[2].data = cumulativeGoal;
  projectionChart.data.datasets[2].borderColor = c.goalLine;
  projectionChart.update('none');
}

// Toast
function showToast(){
  const t = document.getElementById('toast');
  t.classList.add('show');
  setTimeout(()=>t.classList.remove('show'), 2000);
}

// === CALCUL DE L'INDICE DE SOUVERAINETÉ ÉCONOMIQUE ===
function updateSovereigntyIndex() {
  // Valeurs de référence (exemple Inqom Gestion). Pour une v7.1, on pourra rendre ces champs configurables.
  const distribution = 25; // Vente directe Inqom = 25/25
  const data = 23;         // Hébergement souverain (FR) = 23/25
  const relation = 25;     // Relation contractuelle détenue = 25/25
  const value = 22;        // Marge > 60% = 22/25

  const total = distribution + data + relation + value; // /100
  const percent = Math.round(total); // déjà sur 100

  // Sous-scores
  setText('scoreDistribution', distribution);
  setText('scoreData', data);
  setText('scoreRelation', relation);
  setText('scoreValue', value);

  // Jauge
  const fill = document.getElementById("sovereigntyFill");
  const valueEl = document.getElementById("sovereigntyValue");
  const comment = document.getElementById("sovereigntyComment");

  if (fill && valueEl && comment) {
    fill.style.width = percent + "%";
    valueEl.textContent = percent + " %";

    // Dégradé progressif du rouge au vert basé sur le pourcentage
if (percent < 40) {
  fill.style.background = "linear-gradient(90deg, #c0392b 0%, #e74c3c 100%)";
  comment.textContent = "Votre modèle dépend fortement de prestataires tiers, ce qui fragilise la captation de la valeur.";
} else if (percent < 70) {
  fill.style.background = "linear-gradient(90deg, #e67e22 0%, #f39c12 50%, #f1c40f 100%)";
  comment.textContent = "Votre modèle est partiellement souverain : la dépendance à certains acteurs externes reste significative.";
} else {
  fill.style.background = "linear-gradient(90deg, #f1c40f 0%, #52c41a 50%, #27ae60 100%)";
  comment.textContent = "Votre modèle repose sur une distribution directe et un contrôle fort de la donnée, garantissant la pérennité de vos marges.";
}
  }
}

// PDF Export (with cover page; includes sovereignty block)
async function exportPDF(){
  const { jsPDF } = window.jspdf;
  const A4_W = 210, A4_H = 297; // mm
  const MARGIN = 12; // mm
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const dateStr = new Date().toLocaleDateString('fr-FR');
  const cabinet = (document.getElementById('cabinetName').value || '—').trim();

  // PAGE 1: COVER
  // Gradient background
  const gradCanvas = document.createElement('canvas');
  gradCanvas.width = 800; gradCanvas.height = 1131;
  const gctx = gradCanvas.getContext('2d');
  const grd = gctx.createLinearGradient(0,0,800,1131);
  grd.addColorStop(0,'#667eea'); grd.addColorStop(1,'#764ba2');
  gctx.fillStyle = grd; gctx.fillRect(0,0,800,1131);
  // Logo
  const logoImg = await loadImage('./logo.png');
  const logoW = 140, logoH = 140;
  gctx.drawImage(logoImg, (800-logoW)/2, 120, logoW, logoH);
  // Title text
  gctx.fillStyle = '#ffffff';
  gctx.font = 'bold 42px Poppins, sans-serif';
  gctx.textAlign = 'center';
  gctx.fillText('Analyse de rentabilité', 400, 330);
  gctx.font = 'bold 34px Poppins, sans-serif';
  gctx.fillText('Inqom Gestion', 400, 375);
  gctx.font = 'normal 22px Poppins, sans-serif';
  gctx.fillText('Rapport généré le ' + dateStr, 400, 430);
  gctx.font = 'normal 22px Poppins, sans-serif';
  gctx.fillText('Simulation réalisée pour : ' + cabinet, 400, 470);

  const coverData = gradCanvas.toDataURL('image/png');
  pdf.addImage(coverData, 'PNG', 0, 0, A4_W, A4_H);

  // PAGE 2+: Content
  pdf.addPage('a4', 'portrait');

  // Capture & add sections in order (including sovereignty section)
  const sections = [
    document.getElementById('indicators'),
    document.getElementById('sovereigntySection'),
    document.querySelector('.ratios'),
    document.getElementById('analysisBox'),
    document.getElementById('mainChart').parentElement.parentElement,
    document.getElementById('projectionChart').parentElement.parentElement
  ];

  let y = MARGIN;
  for (const section of sections){
    const img = await sectionToImage(section, 2); // scale 2 for readability
    const pageWidth = A4_W - 2*MARGIN;
    const ratio = img.height / img.width;
    const targetH = pageWidth * ratio;
    if (y + targetH > A4_H - MARGIN){
      pdf.addPage('a4', 'portrait');
      y = MARGIN;
    }
    pdf.addImage(img.dataUrl, 'PNG', MARGIN, y, pageWidth, targetH);
    y += targetH + 6;
  }

  // Recommendations section (last)
  const rec = buildRecommendations();
  const recHeight = 40; // approximate
  if (y + recHeight > A4_H - MARGIN){
    pdf.addPage('a4', 'portrait');
    y = MARGIN;
  }
  pdf.setFont('helvetica','bold'); pdf.setFontSize(14); pdf.setTextColor(38, 92, 170);
  pdf.text('Recommandations stratégiques Inqom', MARGIN, y); y += 8;
  pdf.setFont('helvetica','normal'); pdf.setFontSize(11); pdf.setTextColor(33,33,33);
  const lines = pdf.splitTextToSize(rec, A4_W - 2*MARGIN);
  pdf.text(lines, MARGIN, y); y += 6;

  // Footer
  pdf.setFontSize(9); pdf.setTextColor(120);
  pdf.text(`Inqom · ${dateStr}`, MARGIN, A4_H - 6);

  const safeCabinet = cabinet.replace(/[^a-z0-9-_]+/gi,'_').substring(0,40);
  pdf.save(`Analyse-Inqom-${safeCabinet || 'Cabinet'}-${dateStr}.pdf`);
}

function loadImage(src){
  return new Promise((resolve,reject)=>{
    const img = new Image(); img.crossOrigin = 'anonymous'; img.onload=()=>resolve(img); img.onerror=reject; img.src = src;
  });
}

async function sectionToImage(el, scale=2){
  const canvas = await html2canvas(el, { backgroundColor: '#ffffff', scale });
  return { dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height };
}

function buildRecommendations(){
  const clients = parseInt(document.getElementById('clients').value)||0;
  const seuilText = (document.getElementById('valBreakEven').textContent||'').split(' ')[0];
  const seuil = parseInt(seuilText)||0;
  const revenue = parseFloat(document.getElementById('revenue').value)||25;
  const PURCHASE_PRICE = 7;
  const marginUnit = (revenue - PURCHASE_PRICE) * 12;

  if (clients < seuil){
    const delta = Math.max(0, seuil - clients);
    return `Le modèle reste sous son point mort. Prioriser l’équipement des clients à fort volume de flux. Objectif immédiat : ${delta} client(s) supplémentaires. Activez une campagne ciblée (créateurs, retail, restauration) et synchronisez les flux entrants pour accélérer la montée en charge.`;
  } else if (clients === seuil){
    return `Point mort atteint : chaque nouveau client crée désormais de la marge nette. Recommandez un pack Gestion en montée de gamme et mesurez l’adoption mensuelle. Objectif : transformer l’équilibre en excédent durable via des offres groupées.`;
  } else {
    return `Modèle excédentaire : capitaliser sur la dynamique. Visez l’extension (filiales/partenaires) et l’augmentation du panier moyen. Chaque client additionnel ajoute environ ${Math.round(marginUnit).toLocaleString('fr-FR')} € de marge/an.`;
  }
}

// Toast trigger
function showToast(){
  const t = document.getElementById('toast');
  t.classList.add('show');
  setTimeout(()=>t.classList.remove('show'), 2000);
}
