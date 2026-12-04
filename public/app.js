{
const sb = supabase.createClient(window.LOGOS_CFG.url, window.LOGOS_CFG.key);
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brl = v => v == null || v === '' || isNaN(v) ? '–' : (v < 0 ? '−' : '') + 'R$ ' + Math.abs(+v).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const brl0 = v => (v < 0 ? '−' : '') + 'R$ ' + Math.abs(Math.round(v)).toLocaleString('pt-BR');
const pct = v => (v * 100).toLocaleString('pt-BR', {minimumFractionDigits: 1, maximumFractionDigits: 1}) + '%';
const parseV = s => { if (s === '' || s == null) return null; const n = parseFloat(String(s).replace(/\./g, '').replace(',', '.')); return isNaN(n) ? null : n; };
const fmtIn = v => v == null ? '' : (+v).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const CLS = ['Receita de venda','Recebimento de terceiro – a repassar (sócia/profissional)','Devolução de recebimento de terceiro','Repasse a profissional','Retirada de sócio – pró-labore/distribuição','Aporte de sócio','Despesa da empresa paga pelo sócio','DAS rateado – CNPJ de sócio (descontar no repasse)','DAS MEI de profissional (descontar no repasse)','DAS Avine','Taxa de antecipação','Taxa de cartão (MDR)','Transferência entre contas','Movimentação de aplicação','Academia (dinheiro de terceiro)','Gestão estratégica','Despesa operacional','Fatura de cartão / instituição de pagamento','Estorno / devolução de fornecedor','Duplicidade – excluir','Outro'];
const STS_ALL = ['Pendente','Em análise','Justificado','Conciliado','Aprovado (Logos)'];
const RES = new Set(['Justificado','Conciliado','Aprovado (Logos)']);
const PAPEIS = {logos_admin:'Lógos – aprovador', logos_analista:'Lógos – analista', cliente_gestor:'Cliente – gestor', cliente_leitor:'Cliente – leitor'};
let me = null, clientes = [], cli = null, meses = [], mes = null, alertas = [], sel = null, orc = null, P = null, base = null;
const isLogos = () => me && ['logos_admin','logos_analista'].includes(me.papel);
const canEdit = () => isLogos() || (me && me.papel === 'cliente_gestor');
const stsFor = () => me.papel === 'logos_admin' ? STS_ALL : isLogos() ? STS_ALL.slice(0, 4) : STS_ALL.slice(0, 3);
const show = id => { ['#v-login','#v-espera'].forEach(s => $(s).classList.toggle('hidden', s !== id)); };

/* ---------- rotas ---------- */
function route() {
  if (!me || !me.papel) return;
  let v = (location.hash || '#painel').slice(1);
  if (!['painel','conciliacao','orcamento','usuarios'].includes(v) || (v === 'usuarios' && me.papel !== 'logos_admin')) v = 'painel';
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('nav a').forEach(a => a.dataset.v === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (v === 'usuarios') loadUsers();
}
window.addEventListener('hashchange', route);

/* ---------- autenticação ---------- */
$('#f-login').addEventListener('submit', async e => {
  e.preventDefault(); const m = $('#l-msg'); m.textContent = 'Entrando…';
  const { error } = await sb.auth.signInWithPassword({ email: $('#l-email').value.trim(), password: $('#l-senha').value });
  m.textContent = error ? 'E-mail ou senha incorretos.' : '';
  if (!error) $('#imp-go').addEventListener('click', async () => {
  const m = $('#imp-msg'), f = $('#imp-file').files[0];
  if (!f) { m.textContent = 'Escolha o arquivo.'; return; }
  let J; try { J = JSON.parse(await f.text()); } catch (e) { m.textContent = 'Arquivo inválido.'; return; }
  if (J.formato !== 'logos-conciliacao-v1') { m.textContent = 'Formato não reconhecido.'; return; }
  m.textContent = 'Importando…';
  try {
    let { data: c } = await sb.from('clientes').select('*').eq('cnpj', J.cliente.cnpj).maybeSingle();
    if (!c) { const r = await sb.from('clientes').insert(J.cliente).select().single(); if (r.error) throw r.error; c = r.data; }
    let n = 0;
    for (const ms of J.meses) {
      const { alertas: al, ...row } = ms;
      const r = await sb.from('meses').upsert({ ...row, cliente_id: c.id }, { onConflict: 'cliente_id,competencia' }).select().single();
      if (r.error) throw r.error;
      for (let i = 0; i < al.length; i += 200) {
        const chunk = al.slice(i, i + 200).map(a => ({ ...a, cliente_id: c.id, mes_id: r.data.id }));
        const q = await sb.from('alertas').upsert(chunk, { onConflict: 'mes_id,ref', ignoreDuplicates: true });
        if (q.error) throw q.error; n += chunk.length;
      }
    }
    if (J.orcamento) { const o = await sb.from('orcamentos').upsert({ cliente_id: c.id, referencia: J.orcamento.referencia, base: J.orcamento.base }, { onConflict: 'cliente_id,referencia' }); if (o.error) throw o.error; }
    m.textContent = `Importado: ${J.cliente.nome}, ${J.meses.length} mês(es), ${n} alertas processados.`;
    const { data: cs } = await sb.from('clientes').select('*').order('nome'); clientes = cs || []; cli = clientes.find(x => x.id === c.id); await loadCliente();
  } catch (e) { m.textContent = 'Erro na importação: ' + (e.message || e); }
});

boot();
});
$('#l-reset').addEventListener('click', async () => {
  const m = $('#l-msg'), em = $('#l-email').value.trim();
  if (!em) { m.textContent = 'Informe o e-mail acima.'; return; }
  const { error } = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin });
  m.textContent = error ? 'Não foi possível enviar agora.' : 'Se o e-mail estiver cadastrado, você receberá um link para criar nova senha.';
});
$('#sair').addEventListener('click', async () => { await sb.auth.signOut(); location.hash = ''; location.reload(); });
sb.auth.onAuthStateChange(async (ev) => {
  if (ev === 'PASSWORD_RECOVERY') {
    show('#v-login'); $('#l-msg').textContent = 'Digite a nova senha no campo Senha e clique em Entrar.';
    $('#f-login').onsubmit = async e => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: $('#l-senha').value }); $('#l-msg').textContent = error ? 'Senha inválida (mínimo 6 caracteres).' : 'Senha alterada.'; if (!error) location.reload(); };
  }
});

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  document.querySelectorAll('.view').forEach(s => s.classList.remove('on'));
  if (!session) { show('#v-login'); return; }
  const { data: p } = await sb.from('perfis').select('*').eq('user_id', session.user.id).maybeSingle();
  me = p || { papel: null, email: session.user.email };
  $('#user').classList.remove('hidden'); $('#user-n').textContent = (me.nome || me.email || '') + (me.papel ? ' · ' + PAPEIS[me.papel] : '');
  if (!me.papel) { show('#v-espera'); return; }
  show(null); $('#nav').classList.remove('hidden'); $('#nav-adm').classList.toggle('hidden', me.papel !== 'logos_admin');
  const { data: cs } = await sb.from('clientes').select('*').order('nome');
  clientes = cs || [];
  if (isLogos() && clientes.length > 1) {
    $('#sel-cliente').classList.remove('hidden');
    $('#sel-cliente').innerHTML = clientes.map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('');
  }
  cli = isLogos() ? clientes[0] : clientes.find(c => c.id === me.cliente_id);
  if (!cli) { $('#p-h1').textContent = 'Nenhum cliente disponível.'; route(); return; }
  await loadCliente(); route();
}
$('#sel-cliente').addEventListener('change', async e => { cli = clientes.find(c => c.id === e.target.value); sel = null; await loadCliente(); });

async function loadCliente() {
  const { data: ms } = await sb.from('meses').select('*').eq('cliente_id', cli.id).order('competencia');
  meses = ms || []; mes = meses[meses.length - 1] || null;
  const { data: o } = await sb.from('orcamentos').select('*').eq('cliente_id', cli.id).order('referencia', { ascending: false }).limit(1).maybeSingle();
  orc = o; initOrc();
  renderMonths(); await loadMes();
}
function renderMonths() { $('#months').innerHTML = meses.map(m => `<button data-m="${m.id}" aria-pressed="${mes && m.id === mes.id}">${esc(m.curto)}</button>`).join(''); }
$('#months').addEventListener('click', async e => { const b = e.target.closest('button'); if (!b) return; mes = meses.find(m => m.id === b.dataset.m); sel = null; renderMonths(); await loadMes(); });
$('#b-refresh').addEventListener('click', () => loadMes());

async function loadMes() {
  if (!mes) return;
  $('#client').textContent = cli.nome + ' · fechamento de ' + mes.nome;
  const { data, error } = await sb.from('alertas').select('*').eq('mes_id', mes.id).order('ref');
  alertas = error ? [] : data;
  fillConcs(); renderPainel(); renderList();
  if (sel) openSheet(sel);
}

/* ---------- painel ---------- */
function renderPainel() {
  const ind = mes.indicadores || {}, A = alertas, open = A.filter(a => !RES.has(a.status)).length;
  const bars = ind.bars || [], ok = bars.reduce((s, b) => s + b[2], 0), tot = bars.reduce((s, b) => s + b[3], 0) || 1;
  $('#p-h1').textContent = mes.titulo || ''; $('#p-lead').textContent = mes.resumo || '';
  $('#kpis').innerHTML = [
    ['Conciliado automaticamente', pct(ok / tot), `${ok} de ${tot} itens cruzados`],
    ['Alertas abertos', open, `de ${A.length} gerados · ${A.filter(a => a.severidade === 'Alta' && !RES.has(a.status)).length} de severidade alta`],
    ind.k3 || ['', '', ''],
    ['Faturamento mínimo ' + (orc ? orc.referencia : ''), orc ? brl0(calc().min) : '–', 'ponto de equilíbrio (aba Orçamento)']
  ].map(k => `<div class="kpi"><small>${esc(k[0])}</small><strong class="num" style="text-align:left">${esc(k[1])}</strong><span>${esc(k[2])}</span></div>`).join('');
  $('#bars-auto').innerHTML = bars.map(r => { const p = r[3] ? r[2] / r[3] : 0; return `<div class="bar"><div class="lab">${esc(r[0])}<em>${esc(r[1])} · ${r[2]} de ${r[3]}</em></div><div class="track"><div class="fill ${p >= .999 ? 'full' : ''}" style="width:${(p * 100).toFixed(1)}%"></div></div><div class="num">${pct(p)}</div></div>`; }).join('');
  $('#cx-t').textContent = ind.cx_t || ''; $('#cx-s').textContent = ind.cx_s || '';
  const cb = ind.cx_bars || [], tt = cb.reduce((s, x) => s + x[1], 0) || 1;
  $('#bars-comp').innerHTML = cb.map(c => `<div class="bar"><div class="lab">${esc(c[0])}</div><div class="track"><div class="fill" style="width:${(c[1] / tt * 100).toFixed(1)}%"></div></div><div class="num">${brl0(c[1])}</div></div>`).join('');
  $('#cx-n').innerHTML = (ind.cx_n || []).map(n => `<p class="sub" style="margin-top:10px">${esc(n)}</p>`).join('');
  const by = {}; A.forEach(a => { const b = by[a.conciliacao] || (by[a.conciliacao] = {Alta: 0, 'Média': 0, Baixa: 0, o: 0, r: 0}); b[a.severidade]++; RES.has(a.status) ? b.r++ : b.o++; });
  $('#t-resumo tbody').innerHTML = Object.keys(by).sort((x, y) => parseInt(x.slice(1)) - parseInt(y.slice(1))).map(k => { const b = by[k]; return `<tr><td>${esc(k)}</td><td class="num">${b.Alta || ''}</td><td class="num">${b['Média'] || ''}</td><td class="num">${b.Baixa || ''}</td><td class="num"><b>${b.o}</b></td><td class="num">${b.r}</td></tr>`; }).join('');
}

/* ---------- conciliação ---------- */
function fillConcs() {
  const cs = [...new Set(alertas.map(a => a.conciliacao))].sort((x, y) => parseInt(x.slice(1)) - parseInt(y.slice(1)));
  const cur = $('#fc').value;
  $('#fc').innerHTML = '<option value="">Todas as conciliações</option>' + cs.map(c => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('');
  $('#fst').innerHTML = '<option value="">Todo status</option><option value="abertos">Só abertos</option>' + STS_ALL.map(s => `<option>${esc(s)}</option>`).join('');
}
['#fc','#fs','#fst'].forEach(s => $(s).addEventListener('change', renderList)); $('#fq').addEventListener('input', renderList);
function filtered() {
  const c = $('#fc').value, s = $('#fs').value, t = $('#fst').value, q = $('#fq').value.trim().toLowerCase();
  return alertas.filter(a => (!c || a.conciliacao === c) && (!s || a.severidade === s) && (!t || (t === 'abertos' ? !RES.has(a.status) : a.status === t)) &&
    (!q || [a.titulo, a.e_desc, a.s_desc, a.motivo, a.codigo, String(a.e_valor)].join(' ').toLowerCase().includes(q)));
}
function renderList() {
  const L = filtered();
  $('#list').innerHTML = L.map(a => `<button class="item" role="option" data-id="${a.id}" aria-selected="${sel === a.id}"><span class="pill s-${a.severidade}">${esc(a.severidade)}</span><span class="t">${esc(a.codigo)} · ${esc(a.titulo)}</span><span class="st ${RES.has(a.status) ? 'ok' : ''}">${esc(a.status)}</span><span class="m">${esc(a.e_data || '')} · ${esc((a.e_desc || '').slice(0, 70))} · <span class="num">${brl(a.e_valor)}</span></span></button>`).join('') || '<p style="padding:14px">Nenhum alerta com esses filtros.</p>';
  $('#cnt').textContent = `${L.length} alerta(s) na lista · ${alertas.filter(a => !RES.has(a.status)).length} abertos no mês`;
  if (!sel && L[0]) openSheet(L[0].id);
}
$('#list').addEventListener('click', e => { const b = e.target.closest('.item'); if (b) openSheet(b.dataset.id); });

function openSheet(id) {
  sel = id; const a = alertas.find(x => x.id === id); if (!a) return;
  document.querySelectorAll('.item').forEach(b => b.setAttribute('aria-selected', b.dataset.id === id));
  const ed = canEdit() && !(me.papel === 'cliente_gestor' && ['Conciliado','Aprovado (Logos)'].includes(a.status));
  const dis = ed ? '' : 'disabled';
  const v = (c, s) => a[c] ?? a[s] ?? '';
  const sts = stsFor(); if (!sts.includes(a.status)) sts.push(a.status);
  $('#sheet').innerHTML = `<h2>${esc(a.titulo)}</h2><p class="meta"><span class="pill s-${a.severidade}">${esc(a.severidade)}</span> ${esc(a.ref)} · ${esc(a.codigo)} · ${esc(a.conciliacao)}</p>
  <div class="cols"><div class="col"><h3>Importado (somente leitura)</h3>
   <div class="f"><label>Fonte</label><div class="v">${esc(a.e_fonte)}</div></div>
   <div class="f"><label>Data</label><div class="v">${esc(a.e_data)}</div></div>
   <div class="f"><label>Descrição</label><div class="v">${esc(a.e_desc)}</div></div>
   <div class="f"><label>Valor</label><div class="v num" style="text-align:left;font-weight:700">${brl(a.e_valor)}</div></div></div>
  <div class="col r"><h3>Conciliado ${ed ? '(editável)' : '(somente leitura)'}</h3>
   <div class="f"><label for="r-df">Fonte / contrapartida</label><input id="r-df" ${dis} value="${esc(v('c_fonte','s_fonte'))}" placeholder="Ex.: Itaú – extrato, Inter, caixa"></div>
   <div class="f"><label for="r-dd">Data efetiva</label><input id="r-dd" ${dis} value="${esc(v('c_data','s_data'))}" placeholder="dd/mm/aaaa"></div>
   <div class="f"><label for="r-dx">Descrição</label><input id="r-dx" ${dis} value="${esc(v('c_desc','s_desc'))}"></div>
   <div class="f"><label for="r-dv">Valor (R$)</label><input id="r-dv" ${dis} inputmode="decimal" value="${esc(fmtIn(a.c_valor ?? a.s_valor))}" placeholder="0,00"></div>
   <div class="f"><label for="r-cls">Classificação</label><select id="r-cls" ${dis}><option value="">Selecionar…</option>${CLS.map(c => `<option ${a.classificacao === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div></div></div>
  <div class="diff" id="diff"></div>
  <p class="why"><b>Motivo provável:</b> ${esc(a.motivo)}</p><p class="why"><b>Ação sugerida:</b> ${esc(a.acao)}</p>
  <div class="f"><label for="r-just">Justificativa / comprovante (${esc(a.campo)})</label><textarea id="r-just" ${dis}>${esc(a.justificativa || '')}</textarea></div>
  <div class="f"><label for="r-st">Status</label><select id="r-st" ${dis}>${sts.map(x => `<option ${a.status === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
  ${ed ? `<div class="acts"><button class="btn p" id="b-save">Salvar</button>${a.s_valor != null && isLogos() ? '<button class="btn" id="b-sug">Aceitar sugestão</button>' : ''}${isLogos() ? '<button class="btn" id="b-dup">Marcar duplicidade</button>' : ''}</div>` : ''}
  <p class="msg" id="r-msg"></p><div class="hist" id="hist"></div>`;
  const upd = () => { const val = parseV($('#r-dv').value); const d = val == null ? a.e_valor : (a.e_valor ?? 0) - val; const el = $('#diff'); el.innerHTML = `<span>Diferença (importado − conciliado)</span><span class="num">${brl(d)}</span>`; el.classList.toggle('zero', d != null && Math.abs(d) < 0.005); };
  $('#r-dv').addEventListener('input', upd); upd();
  if (ed) {
    $('#b-save').onclick = () => save(a);
    const sg = $('#b-sug'); if (sg) sg.onclick = () => { $('#r-dv').value = fmtIn(a.s_valor); $('#r-df').value = a.s_fonte || ''; $('#r-dd').value = a.s_data || ''; $('#r-dx').value = a.s_desc || ''; $('#r-st').value = 'Conciliado'; upd(); if (!$('#r-cls').value) { $('#r-msg').textContent = 'Escolha a classificação e salve.'; return; } save(a); };
    const dp = $('#b-dup'); if (dp) dp.onclick = () => { $('#r-cls').value = 'Duplicidade – excluir'; $('#r-dv').value = fmtIn(a.e_valor); $('#r-st').value = 'Conciliado'; upd(); save(a); };
  }
  renderHist(a);
}
async function renderHist(a) {
  const { data: h } = await sb.from('alerta_historico').select('*').eq('alerta_id', a.id).order('em', { ascending: false }).limit(8);
  if (sel !== a.id) return;
  if (!h || !h.length) { $('#hist').textContent = 'Sem alterações registradas.'; return; }
  const ids = [...new Set(h.map(x => x.user_id).filter(Boolean))];
  const { data: ns } = await sb.rpc('fn_nomes', { ids }); const nm = {}; (ns || []).forEach(n => nm[n.user_id] = n.nome);
  $('#hist').innerHTML = '<b>Histórico</b><br>' + h.map(x => `${esc(new Date(x.em).toLocaleString('pt-BR'))} · ${esc(nm[x.user_id] || 'Usuário')} · ${esc(x.status)}${x.c_valor != null ? ' · ' + esc(brl(x.c_valor)) : ''}`).join('<br>');
}
async function save(a) {
  const m = $('#r-msg');
  const rec = { status: $('#r-st').value, classificacao: $('#r-cls').value || null, c_fonte: $('#r-df').value.trim() || null, c_data: $('#r-dd').value.trim() || null, c_desc: $('#r-dx').value.trim() || null, c_valor: parseV($('#r-dv').value), justificativa: $('#r-just').value.trim() || null };
  if (RES.has(rec.status) && !rec.classificacao) { m.textContent = 'Escolha a classificação antes de resolver o alerta.'; return; }
  const d = rec.c_valor == null ? a.e_valor : (a.e_valor ?? 0) - rec.c_valor;
  if (rec.status === 'Conciliado' && d != null && Math.abs(d) >= 0.005 && !rec.justificativa) { m.textContent = 'Há diferença: explique o motivo na justificativa.'; return; }
  m.textContent = 'Salvando…';
  const { data, error } = await sb.from('alertas').update(rec).eq('id', a.id).select().single();
  if (error) { m.textContent = (error.message || 'Não foi possível salvar.').replace(/^.*?:\s*/, ''); return; }
  Object.assign(a, data); m.textContent = 'Salvo. O lançamento importado continua intacto; esta é a versão conciliada.';
  renderPainel(); renderList(); renderHist(a);
}

/* ---------- orçamento ---------- */
function initOrc() {
  if (!orc) { $('#o-ref').textContent = 'O próximo mês'; return; }
  const O = orc.base; const avg = (O.fat[0] + O.fat[1]) / 2;
  base = { fat: avg, seg: .15, dias: 22 }; O.fixos.forEach((x, i) => base['f' + i] = x[1]); O.semi.forEach((x, i) => base['s' + i] = x[1]); O.var.forEach((x, i) => base['v' + i] = x[1]);
  P = { ...base, ...(orc.premissas || {}) };
  $('#o-ref').textContent = orc.referencia.replace('/', ' de 20').replace('Dez', 'Dezembro');
  $('#o-sub').textContent = isLogos() ? 'Campos amarelos são editáveis. Salvar guarda as premissas para o cliente ver.' : 'Premissas definidas pela Lógos. Você pode simular valores; a simulação não é salva.';
  $('#o-acts').classList.toggle('hidden', !isLogos());
  renderInputs(); renderOrc();
}
function calc() {
  if (!orc) return { min: 0 };
  const O = orc.base;
  const fx = O.fixos.reduce((s, x, i) => s + (+P['f' + i] || 0), 0), se = O.semi.reduce((s, x, i) => s + (+P['s' + i] || 0), 0), vr = O.var.reduce((s, x, i) => s + (+P['v' + i] || 0), 0);
  const mc = 1 - vr, min = mc > 0 ? (fx + se) / mc : 0; return { fx, se, vr, mc, min, meta: min * (1 + (+P.seg || 0)), res: P.fat * mc - fx - se };
}
function renderInputs() {
  const O = orc.base, avg = (O.fat[0] + O.fat[1]) / 2;
  const row = (k, l, e, isP) => `<div class="in"><label for="i-${k}">${esc(l)}<em>${esc(e)}</em></label><input id="i-${k}" data-k="${k}" data-p="${isP ? 1 : 0}" inputmode="decimal" value="${isP ? ((+P[k]) * 100).toLocaleString('pt-BR', {maximumFractionDigits: 2}) : (+P[k]).toLocaleString('pt-BR', {maximumFractionDigits: 2})}"></div>`;
  $('#ins').innerHTML = `<div class="grp">Receita e metas</div>${row('fat', 'Faturamento projetado (R$)', 'média dos meses-base: ' + brl0(avg))}${row('seg', 'Margem de segurança (%)', 'folga sobre o mínimo', 1)}${row('dias', 'Dias úteis no mês', 'terça a sábado, descontando feriados')}
  <div class="grp">Custos fixos (R$/mês)</div>${O.fixos.map((x, i) => row('f' + i, x[0], x[2])).join('')}
  <div class="grp">Semi-fixos (R$/mês)</div>${O.semi.map((x, i) => row('s' + i, x[0], x[2])).join('')}
  <div class="grp">Variáveis (% do faturamento)</div>${O.var.map((x, i) => row('v' + i, x[0], x[2], 1)).join('')}`;
}
$('#ins').addEventListener('input', e => { const t = e.target; if (!t.dataset.k) return; const v = parseV(t.value); if (v == null) return; P[t.dataset.k] = t.dataset.p === '1' ? v / 100 : v; renderOrc(); });
function renderOrc() {
  if (!orc) return; const c = calc(), O = orc.base;
  $('#h-min').textContent = brl0(c.min); $('#o-min').textContent = brl0(c.min); $('#o-dia').textContent = `≈ ${brl0(c.min / (+P.dias || 1))} por dia útil · fixos + semi-fixos ${brl0(c.fx + c.se)} ÷ margem ${pct(c.mc)}`;
  $('#o-meta').textContent = brl0(c.meta); $('#o-res').textContent = brl0(c.res) + ' (' + pct(P.fat ? c.res / P.fat : 0) + ')'; $('#o-mc').textContent = pct(c.mc);
  const steps = [['Faturamento projetado', P.fat, '']].concat(O.var.map((x, i) => ['− ' + x[0], -P.fat * P['v' + i], 'neg'])).concat([['− Custos fixos', -c.fx, 'neg'], ['− Semi-fixos', -c.se, 'neg'], ['= Resultado operacional', c.res, c.res >= 0 ? 'res' : 'bad']]);
  const mx = Math.max(...steps.map(s => Math.abs(s[1]))) || 1;
  $('#wf').innerHTML = steps.map(s => `<div class="bar"><div class="lab">${esc(s[0])}</div><div class="track"><div class="fill ${s[2]}" style="width:${(Math.abs(s[1]) / mx * 100).toFixed(1)}%"></div></div><div class="num">${brl0(s[1])}</div></div>`).join('');
  $('#fora').textContent = 'Fora do orçamento (médias mensais): ' + O.fora.map(f => `${f[0]} ${brl0(f[1])}`).join(' · ') + '.';
}
$('#o-reset').onclick = () => { P = { ...base }; renderInputs(); renderOrc(); $('#o-msg').textContent = 'Premissas voltaram às médias (ainda não salvas).'; };
$('#o-save').onclick = async () => {
  const m = $('#o-msg'); m.textContent = 'Salvando…';
  const { error } = await sb.from('orcamentos').update({ premissas: P, atualizado_por: (await sb.auth.getUser()).data.user.id, atualizado_em: new Date().toISOString() }).eq('id', orc.id);
  m.textContent = error ? 'Não foi possível salvar.' : 'Premissas salvas; o cliente passa a ver estes valores.';
};

/* ---------- usuários (aprovador Lógos) ---------- */
function fillNovo() {
  $('#n-papel').innerHTML = Object.entries(PAPEIS).map(([k, l]) => `<option value="${k}" ${k === 'cliente_gestor' ? 'selected' : ''}>${esc(l)}</option>`).join('');
  $('#n-cli').innerHTML = '<option value="">Cliente…</option>' + clientes.map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('');
}
$('#f-novo').addEventListener('submit', async e => {
  e.preventDefault(); const m = $('#n-msg');
  const body = { nome: $('#n-nome').value.trim(), email: $('#n-email').value.trim(), senha: $('#n-senha').value, papel: $('#n-papel').value, cliente_id: $('#n-cli').value || null };
  if (body.papel.startsWith('cliente') && !body.cliente_id) { m.textContent = 'Escolha o cliente.'; return; }
  m.textContent = 'Criando…';
  const { data, error } = await sb.functions.invoke('criar-usuario', { body });
  let erro = data && data.erro;
  if (error && !erro) { try { erro = (await error.context.json()).erro; } catch (x) { erro = 'Não foi possível criar o usuário.'; } }
  if (erro) { m.textContent = erro; return; }
  m.textContent = `Usuário ${body.email} criado. Envie o endereço da plataforma, o e-mail e a senha inicial.`;
  $('#f-novo').reset(); fillNovo(); loadUsers();
});
async function loadUsers() {
  fillNovo();
  const { data } = await sb.from('perfis').select('*').order('criado_em');
  $('#t-users').innerHTML = (data || []).map(u => `<tr data-id="${u.user_id}"><td>${esc(u.email)}</td><td><input data-f="nome" value="${esc(u.nome || '')}" style="min-height:38px;border:1px solid var(--line);border-radius:8px;padding:4px 8px;width:100%"></td>
    <td><select data-f="papel"><option value="">Sem acesso</option>${Object.entries(PAPEIS).map(([k, l]) => `<option value="${k}" ${u.papel === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></td>
    <td><select data-f="cliente_id"><option value="">—</option>${clientes.map(c => `<option value="${c.id}" ${u.cliente_id === c.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></td>
    <td><button class="btn" data-save>Salvar</button></td></tr>`).join('');
}
$('#t-users').addEventListener('click', async e => {
  if (!e.target.matches('[data-save]')) return;
  const tr = e.target.closest('tr'), g = f => tr.querySelector(`[data-f=${f}]`).value || null;
  const rec = { nome: g('nome'), papel: g('papel'), cliente_id: g('cliente_id') };
  if (rec.papel && rec.papel.startsWith('cliente') && !rec.cliente_id) { $('#u-msg').textContent = 'Perfis de cliente precisam de um cliente.'; return; }
  const { error } = await sb.from('perfis').update(rec).eq('user_id', tr.dataset.id);
  $('#u-msg').textContent = error ? 'Não foi possível salvar.' : 'Perfil atualizado.';
});

$('#imp-go').addEventListener('click', async () => {
  const m = $('#imp-msg'), f = $('#imp-file').files[0];
  if (!f) { m.textContent = 'Escolha o arquivo.'; return; }
  let J; try { J = JSON.parse(await f.text()); } catch (e) { m.textContent = 'Arquivo inválido.'; return; }
  if (J.formato !== 'logos-conciliacao-v1') { m.textContent = 'Formato não reconhecido.'; return; }
  m.textContent = 'Importando…';
  try {
    let { data: c } = await sb.from('clientes').select('*').eq('cnpj', J.cliente.cnpj).maybeSingle();
    if (!c) { const r = await sb.from('clientes').insert(J.cliente).select().single(); if (r.error) throw r.error; c = r.data; }
    let n = 0;
    for (const ms of J.meses) {
      const { alertas: al, ...row } = ms;
      const r = await sb.from('meses').upsert({ ...row, cliente_id: c.id }, { onConflict: 'cliente_id,competencia' }).select().single();
      if (r.error) throw r.error;
      for (let i = 0; i < al.length; i += 200) {
        const chunk = al.slice(i, i + 200).map(a => ({ ...a, cliente_id: c.id, mes_id: r.data.id }));
        const q = await sb.from('alertas').upsert(chunk, { onConflict: 'mes_id,ref', ignoreDuplicates: true });
        if (q.error) throw q.error; n += chunk.length;
      }
    }
    if (J.orcamento) { const o = await sb.from('orcamentos').upsert({ cliente_id: c.id, referencia: J.orcamento.referencia, base: J.orcamento.base }, { onConflict: 'cliente_id,referencia' }); if (o.error) throw o.error; }
    m.textContent = `Importado: ${J.cliente.nome}, ${J.meses.length} mês(es), ${n} alertas processados.`;
    const { data: cs } = await sb.from('clientes').select('*').order('nome'); clientes = cs || []; cli = clientes.find(x => x.id === c.id); await loadCliente();
  } catch (e) { m.textContent = 'Erro na importação: ' + (e.message || e); }
});

boot();
}
