/* Gestão da Produção Leiteira | dados, regras e sincronização.
   Tudo é salvo primeiro no aparelho (funciona sem internet) e sincroniza com a nuvem (Supabase) quando há login e sinal. */
var Leite = (function () {
  var K = "agro-leite-v1", D, CFG = window.AGRO_CONFIG || {}, DIA = 86400000;
  var RACAS = ["Holandesa", "Girolando", "Jersey", "Pardo-suíça", "Gir leiteiro", "Mestiça", "Outra"];
  var CATD = ["Ração e silagem", "Sanidade e medicamentos", "Mão de obra", "Energia", "Inseminação", "Manutenção", "Outros"];
  var ROLES = { dono: "Dono", gerente: "Gerente", campo: "Ordenha" };
  var AV_QUEDA = 0.8, AV_SEM = 3, AV_DEL = 305;
  var estado = { sync: "", msg: "", rodando: false };

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
  }
  function novo() { return { cfg: { nome: "" }, vacas: [], registros: [], outbox: [], lastSync: "", sess: null, modo: "" }; }
  function carregar() { try { var x = JSON.parse(localStorage.getItem(K)); if (x && x.cfg && Array.isArray(x.vacas) && Array.isArray(x.registros)) { x.outbox = x.outbox || []; return x; } } catch (e) {} return novo(); }
  function salvar() { try { localStorage.setItem(K, JSON.stringify(D)); return true; } catch (e) { return false; } }
  D = carregar();

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function iso(ts) { var d = new Date(ts); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function hoje() { return iso(Date.now()); }
  function mais(data, dias) { return iso(new Date(data + "T12:00:00").getTime() + dias * DIA); }
  function dias(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / DIA); }
  function valida(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || "") && iso(new Date(s + "T12:00:00")) === s; }
  function dataBr(s) { return valida(s) ? s.slice(8) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : ""; }
  function curta(s) { return valida(s) ? s.slice(8) + "/" + s.slice(5, 7) : ""; }
  function num(v) { var t = String(v == null ? "" : v).trim(); if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", "."); else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); var n = parseFloat(t); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function rs(v) { v = r2(v); return (v < 0 ? "−" : "") + "R$ " + Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function fmt(v, c) { return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: c == null ? 1 : c }); }
  function pct(v) { return fmt(v * 100, 0) + "%"; }
  function mesNome(ym) { var n = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]; return n[+ym.slice(5) - 1] + " de " + ym.slice(0, 4); }

  /* ---------- perfil e permissões ---------- */
  function perfil() { return D.sess && D.sess.perfil ? D.sess.perfil : { role: "dono", nome: "", propriedade_id: "local" }; }
  function role() { return perfil().role; }
  function gestao() { var r = role(); return r === "dono" || r === "gerente"; }
  function pode(acao) { if (acao === "ordenha") return true; return gestao(); }
  function propId() { return perfil().propriedade_id; }
  function nuvemConfigurada() { return !!(CFG.url && CFG.anon); }
  function logado() { return !!(D.sess && D.sess.token); }
  function modo() { return D.modo; }
  function setModo(m) { D.modo = m; salvar(); }
  function marca(tabela, id) { if (!D.outbox.some(function (o) { return o.t === tabela && o.id === id; })) D.outbox.push({ t: tabela, id: id }); }
  function agora() { return new Date().toISOString(); }

  /* ---------- produção calculada a partir das ordenhas ---------- */
  var cache = null, cv = -1, ver = 0;
  function tocou() { ver++; }
  function vacas(f) { f = f || {}; return D.vacas.filter(function (v) { return !v.deleted && (!f.status || v.status === f.status); }).sort(function (a, b) { return a.brinco.localeCompare(b.brinco, "pt-BR", { numeric: true }); }); }
  function vaca(id) { return D.vacas.find(function (v) { return v.id === id; }); }
  function ords(vid) { return D.registros.filter(function (r) { return !r.deleted && r.tipo === "ordenha" && r.vaca_id === vid; }).sort(function (a, b) { return a.data !== b.data ? (a.data < b.data ? -1 : 1) : (a.turno < b.turno ? -1 : 1); }); }
  function calc() {
    if (cache && cv === ver) return cache;
    var h = hoje(), dia = {}, porVaca = {}, tanque = {};
    D.registros.forEach(function (r) {
      if (r.deleted || r.tipo !== "ordenha") return;
      dia[r.data] = (dia[r.data] || 0) + r.litros;
      if (r.vaca_id) { var pv = porVaca[r.vaca_id] = porVaca[r.vaca_id] || {}; pv[r.data] = (pv[r.data] || 0) + r.litros; }
    });
    var vac = {};
    vacas().forEach(function (v) {
      var pv = porVaca[v.id] || {}, soma = function (a, b) { var s = 0, n = 0; for (var i = a; i <= b; i++) { var d = mais(h, -i); if (pv[d] != null) { s += pv[d]; n++; } } return { s: s, n: n }; };
      var w7 = soma(1, 7), w30 = soma(1, 30), rec = soma(1, 3), base = soma(4, 10), datas = Object.keys(pv).sort(), ult = datas.length ? datas[datas.length - 1] : "";
      var queda = null; if (rec.n >= 2 && base.n >= 3 && base.s > 0) { var ra = rec.s / rec.n, ba = base.s / base.n; if (ra < AV_QUEDA * ba) queda = 1 - ra / ba; }
      vac[v.id] = { hoje: pv[h] || 0, ontem: pv[mais(h, -1)] || 0, media7: w7.n ? r1(w7.s / w7.n) : null, media30: w30.n ? r1(w30.s / w30.n) : null, ult: ult, semDias: ult ? dias(ult, h) : null, queda: queda, del: v.ultimo_parto ? dias(v.ultimo_parto, h) : null, nDias7: w7.n, litros7: r2(w7.s), dias: pv };
    });
    cache = { dia: dia, vac: vac }; cv = ver; return cache;
  }
  function pos(id) { return calc().vac[id]; }
  function serie(n, vid) { var h = hoje(), c = calc(), src = vid ? (c.vac[vid] ? c.vac[vid].dias : {}) : c.dia, L = []; for (var i = n - 1; i >= 0; i--) { var d = mais(h, -i); L.push({ data: d, litros: r2(src[d] || 0) }); } return L; }
  function painel() {
    var c = calc(), h = hoje(), act = vacas({ status: "lactacao" }), l7 = 0, p7 = 0;
    act.forEach(function (v) { var p = c.vac[v.id]; l7 += p.litros7; p7 += p.nDias7; });
    return { hoje: r2(c.dia[h] || 0), ontem: r2(c.dia[mais(h, -1)] || 0), mediaVaca: p7 ? r1(l7 / p7) : null, lactacao: act.length, secas: vacas({ status: "seca" }).length };
  }
  function meses() { var s = {}; s[hoje().slice(0, 7)] = 1; D.registros.forEach(function (r) { if (!r.deleted) s[r.data.slice(0, 7)] = 1; }); return Object.keys(s).sort().reverse(); }
  function mes(ym) {
    var r = { litros: 0, entregue: 0, receita: 0, despesa: 0, porCat: {}, entregas: [], despesas: [] };
    D.registros.forEach(function (x) {
      if (x.deleted || x.data.slice(0, 7) !== ym) return;
      if (x.tipo === "ordenha") r.litros += x.litros;
      else if (x.tipo === "entrega") { r.entregue += x.litros; r.receita += x.valor; r.entregas.push(x); }
      else if (x.tipo === "despesa") { r.despesa += x.valor; r.porCat[x.categoria] = (r.porCat[x.categoria] || 0) + x.valor; r.despesas.push(x); }
    });
    r.litros = r2(r.litros); r.entregue = r2(r.entregue); r.receita = r2(r.receita); r.despesa = r2(r.despesa); r.resultado = r2(r.receita - r.despesa);
    r.preco = r.entregue > 0 ? r2(r.receita / r.entregue) : null; r.custoLitro = r.litros > 0 && r.despesa > 0 ? r2(r.despesa / r.litros) : null; r.diferenca = r2(r.litros - r.entregue);
    var ord = function (a, b) { return a.data < b.data ? 1 : a.data > b.data ? -1 : 0; }; r.entregas.sort(ord); r.despesas.sort(ord); return r;
  }
  function alertas() {
    var L = [], c = calc();
    vacas({ status: "lactacao" }).forEach(function (v) {
      var p = c.vac[v.id], nome = v.brinco + (v.nome ? " · " + v.nome : "");
      if (p.semDias !== null && p.semDias >= AV_SEM) L.push({ tipo: "sem", vaca_id: v.id, nome: nome, texto: "Sem ordenha registrada há " + p.semDias + " dias", ordem: p.semDias });
      else if (p.queda != null) L.push({ tipo: "queda", vaca_id: v.id, nome: nome, texto: "Produção caiu " + pct(p.queda) + " nos últimos 3 dias (média " + fmt(p.media7, 1) + " L/dia)", ordem: -p.queda });
      if (p.del != null && p.del > AV_DEL) L.push({ tipo: "secar", vaca_id: v.id, nome: nome, texto: p.del + " dias em lactação: avaliar a secagem", ordem: -p.del });
    });
    var pr = { queda: 0, sem: 1, secar: 2 };
    return L.sort(function (a, b) { return pr[a.tipo] - pr[b.tipo] || a.ordem - b.ordem; });
  }

  /* ---------- cadastro e lançamentos ---------- */
  function dadosVaca(d) {
    return { brinco: String(d.brinco || "").trim().slice(0, 20), nome: String(d.nome || "").trim().slice(0, 30), raca: RACAS.indexOf(d.raca) >= 0 ? d.raca : "Outra", ultimo_parto: String(d.ultimo_parto || "").trim(), obs: String(d.obs || "").trim().slice(0, 200) };
  }
  function checaVaca(x, id) {
    if (!x.brinco) return "Digite o brinco ou número da vaca.";
    if (x.ultimo_parto && (!valida(x.ultimo_parto) || x.ultimo_parto > hoje())) return "Data do último parto inválida.";
    if (vacas().some(function (v) { return v.id !== id && v.brinco.toLowerCase() === x.brinco.toLowerCase(); })) return "Já existe a vaca " + x.brinco + ".";
    return "";
  }
  function vacaAdd(d) {
    if (!pode("editar")) return { erro: "Só dono ou gerente cadastra vacas." };
    var x = dadosVaca(d), er = checaVaca(x, ""); if (er) return { erro: er };
    var v = { id: uuid(), propriedade_id: propId(), brinco: x.brinco, nome: x.nome, raca: x.raca, ultimo_parto: x.ultimo_parto || null, status: "lactacao", obs: x.obs, deleted: false, updated_at: agora() };
    D.vacas.push(v); marca("vacas", v.id); tocou(); salvar(); return { vaca: v };
  }
  function vacaUpd(id, d) {
    if (!pode("editar")) return { erro: "Seu perfil não pode editar vacas." }; var v = vaca(id); if (!v) return { erro: "Vaca não encontrada." };
    var x = dadosVaca(d), er = checaVaca(x, id); if (er) return { erro: er };
    v.brinco = x.brinco; v.nome = x.nome; v.raca = x.raca; v.ultimo_parto = x.ultimo_parto || null; v.obs = x.obs; v.updated_at = agora(); marca("vacas", id); tocou(); salvar(); return { vaca: v };
  }
  function vacaStatus(id, st) { if (!pode("editar")) return false; var v = vaca(id); if (!v) return false; v.status = st === "seca" ? "seca" : st === "baixada" ? "baixada" : "lactacao"; v.updated_at = agora(); marca("vacas", id); tocou(); salvar(); return true; }
  function parto(id, data) {
    if (!pode("editar")) return { erro: "Só dono ou gerente registra parto." }; var v = vaca(id); if (!v) return { erro: "Vaca não encontrada." };
    if (!valida(data) || data > hoje()) return { erro: "Data do parto inválida." }; if (v.status === "baixada") return { erro: "A vaca foi baixada." };
    v.ultimo_parto = data; v.status = "lactacao"; v.updated_at = agora(); marca("vacas", id); tocou(); salvar(); return { vaca: v };
  }
  function vacaDel(id) {
    if (!pode("editar")) return false; var v = vaca(id); if (!v) return false; v.deleted = true; v.updated_at = agora(); marca("vacas", id);
    D.registros.forEach(function (r) { if (r.vaca_id === id && !r.deleted) { r.deleted = true; r.updated_at = agora(); marca("registros", r.id); } }); tocou(); salvar(); return true;
  }
  function regAdd(d) {
    var tipo = d.tipo; if (["ordenha", "entrega", "despesa"].indexOf(tipo) < 0) return { erro: "Escolha o tipo do lançamento." };
    if (tipo !== "ordenha" && !pode("financeiro")) return { erro: "Só dono ou gerente lança entregas e despesas." };
    if (!valida(d.data)) return { erro: "Escolha a data." }; if (d.data > hoje()) return { erro: "A data não pode ser no futuro." };
    var r = { id: uuid(), propriedade_id: propId(), tipo: tipo, vaca_id: null, data: d.data, turno: "", litros: 0, valor: 0, categoria: "", descricao: String(d.descricao || "").trim().slice(0, 100), obs: String(d.obs || "").trim().slice(0, 200), deleted: false, updated_at: agora() };
    if (tipo === "ordenha") {
      r.turno = d.turno === "tarde" ? "tarde" : "manha"; var l = r2(num(d.litros));
      if (d.vaca) { var v = vaca(d.vaca); if (!v || v.deleted) return { erro: "Escolha a vaca." }; if (v.status !== "lactacao") return { erro: "Esta vaca não está em lactação." }; r.vaca_id = v.id; if (!(l > 0 && l <= 100)) return { erro: "Digite os litros (até 100 por ordenha)." }; }
      else if (!(l > 0 && l <= 20000)) return { erro: "Digite os litros do tanque." };
      var dup = D.registros.find(function (x) { return !x.deleted && x.tipo === "ordenha" && x.data === r.data && x.turno === r.turno && (x.vaca_id || null) === r.vaca_id; });
      if (dup) return { erro: "Já existe esta ordenha (" + fmt(dup.litros, 1) + " L). Peça ao dono ou gerente para excluir antes de lançar de novo." };
      r.litros = l;
    } else if (tipo === "entrega") {
      r.litros = r2(num(d.litros)); r.valor = r2(num(d.valor)); if (!(r.litros > 0 && r.litros <= 1000000)) return { erro: "Digite os litros entregues." }; if (!(r.valor > 0 && r.valor <= 999999999)) return { erro: "Digite o valor recebido." };
    } else {
      r.valor = r2(num(d.valor)); if (!(r.valor > 0 && r.valor <= 999999999)) return { erro: "Digite o valor da despesa." }; r.categoria = CATD.indexOf(d.categoria) >= 0 ? d.categoria : "Outros";
    }
    D.registros.push(r); marca("registros", r.id); tocou(); salvar(); return { registro: r };
  }
  function regDel(id) { if (!pode("editar")) return false; var r = D.registros.find(function (x) { return x.id === id; }); if (!r) return false; r.deleted = true; r.updated_at = agora(); marca("registros", id); tocou(); salvar(); return true; }

  function planilha(L) { return "\ufeff" + L.map(function (r) { return r.map(function (c) { c = String(c); if (/^[=+\-@]/.test(c)) c = "'" + c; return '"' + c.replace(/"/g, '""') + '"'; }).join(";"); }).join("\r\n"); }
  function vir(n) { return n == null || n === "" ? "" : String(n).replace(".", ","); }
  function csvVacas() {
    var L = [["Brinco", "Nome", "Raça", "Situação", "Último parto", "Dias em lactação", "Média 7 dias (L/dia)", "Média 30 dias (L/dia)"]];
    vacas().forEach(function (v) { var p = pos(v.id); L.push([v.brinco, v.nome, v.raca, v.status === "lactacao" ? "Em lactação" : v.status === "seca" ? "Seca" : "Baixada", dataBr(v.ultimo_parto), vir(p.del), vir(p.media7), vir(p.media30)]); });
    return planilha(L);
  }
  function csvRegistros() {
    var L = [["Data", "Tipo", "Vaca", "Turno", "Litros", "Valor (R$)", "Categoria", "Descrição", "Observação"]];
    D.registros.filter(function (r) { return !r.deleted; }).sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; }).forEach(function (r) { var v = r.vaca_id ? vaca(r.vaca_id) : null; if (r.vaca_id && (!v || v.deleted)) return; L.push([dataBr(r.data), r.tipo === "ordenha" ? "Ordenha" : r.tipo === "entrega" ? "Entrega" : "Despesa", v ? v.brinco : (r.tipo === "ordenha" ? "Tanque" : ""), r.turno === "manha" ? "Manhã" : r.turno === "tarde" ? "Tarde" : "", vir(r.litros || ""), vir(r.valor || ""), r.categoria, r.descricao, r.obs]); });
    return planilha(L);
  }

  /* ---------- nuvem ---------- */
  function ping(m) { estado.msg = m; if (Leite.onEstado) Leite.onEstado(); }
  function http(met, caminho, corpo, extra, semAuth) {
    var h = { "apikey": CFG.anon, "Content-Type": "application/json" };
    if (!semAuth && D.sess) h.Authorization = "Bearer " + D.sess.token;
    Object.keys(extra || {}).forEach(function (k) { h[k] = extra[k]; });
    return fetch(CFG.url.replace(/\/$/, "") + caminho, { method: met, headers: h, body: corpo ? JSON.stringify(corpo) : undefined }).then(function (r) {
      return r.text().then(function (tx) { var j = null; try { j = tx ? JSON.parse(tx) : null; } catch (e) {} if (!r.ok) { var er = new Error((j && (j.msg || j.message || j.error_description || j.error)) || ("Erro " + r.status)); er.status = r.status; throw er; } return j; });
    });
  }
  function comRenovacao(f) {
    return f().catch(function (e) {
      if (e.status === 401 && D.sess && D.sess.refresh) return renovar().then(f);
      throw e;
    });
  }
  function renovar() {
    return http("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: D.sess.refresh }, null, true).then(function (j) { D.sess.token = j.access_token; D.sess.refresh = j.refresh_token || D.sess.refresh; salvar(); }).catch(function (e) { D.sess = null; salvar(); throw e; });
  }
  function carregarPerfil() {
    return http("GET", "/rest/v1/perfis?id=eq." + encodeURIComponent(D.sess.user.id) + "&select=nome,role,propriedade_id").then(function (l) {
      if (!l || !l[0]) throw new Error("Seu usuário ainda não está ligado a uma propriedade.");
      D.sess.perfil = l[0]; salvar();
      return http("GET", "/rest/v1/propriedades?id=eq." + l[0].propriedade_id + "&select=nome").then(function (p) { if (p && p[0]) { D.cfg.nome = p[0].nome; salvar(); } });
    });
  }
  function entrar(email, senha) {
    if (!nuvemConfigurada()) return Promise.reject(new Error("A nuvem ainda não foi configurada."));
    return http("POST", "/auth/v1/token?grant_type=password", { email: email, password: senha }, null, true).then(function (j) {
      D.sess = { token: j.access_token, refresh: j.refresh_token, user: { id: j.user.id, email: j.user.email } }; D.modo = "nuvem"; salvar();
      return carregarPerfil();
    }).then(function () { return sincronizar(); });
  }
  function criarConta(email, senha, nome) {
    if (!nuvemConfigurada()) return Promise.reject(new Error("A nuvem ainda não foi configurada."));
    return http("POST", "/auth/v1/signup", { email: email, password: senha, data: { nome: nome || "" } }, null, true).then(function (j) {
      if (!j || !j.access_token) throw new Error("Conta criada. Confirme o e-mail e depois entre.");
      D.sess = { token: j.access_token, refresh: j.refresh_token, user: { id: j.user.id, email: j.user.email } }; D.modo = "nuvem"; salvar();
      return carregarPerfil();
    }).then(function () { return sincronizar(); });
  }
  function sair() { D.sess = null; D.modo = ""; D.lastSync = ""; D.outbox = []; D.vacas = []; D.registros = []; tocou(); salvar(); }
  function pendentes() { return D.outbox.length; }

  function empurrar(tabela) {
    var ids = D.outbox.filter(function (o) { return o.t === tabela; }).map(function (o) { return o.id; });
    if (!ids.length) return Promise.resolve();
    var lista = D[tabela].filter(function (r) { return ids.indexOf(r.id) >= 0; });
    var feitos = [];
    function lote(i) {
      if (i >= lista.length) return Promise.resolve();
      var parte = lista.slice(i, i + 50);
      return comRenovacao(function () { return http("POST", "/rest/v1/" + tabela + "?on_conflict=id", parte.map(function (r) { var c = {}; Object.keys(r).forEach(function (k) { if (k !== "updated_at") c[k] = r[k]; }); return c; }), { Prefer: "resolution=merge-duplicates,return=minimal" }); })
        .then(function () { parte.forEach(function (r) { feitos.push(r.id); }); return lote(i + 50); });
    }
    return lote(0).then(function () { D.outbox = D.outbox.filter(function (o) { return !(o.t === tabela && feitos.indexOf(o.id) >= 0); }); salvar(); });
  }
  function puxar(tabela) {
    var q = "/rest/v1/" + tabela + "?select=*&order=updated_at.asc&limit=1000" + (D.lastSync ? "&updated_at=gt." + encodeURIComponent(D.lastSync) : "");
    return comRenovacao(function () { return http("GET", q); }).then(function (linhas) {
      var maior = D.lastSync;
      (linhas || []).forEach(function (r) {
        if (r.updated_at > maior) maior = r.updated_at;
        if (D.outbox.some(function (o) { return o.t === tabela && o.id === r.id; })) return;
        if (tabela === "registros") { r.valor = Number(r.valor); r.litros = Number(r.litros); }
        var i = D[tabela].findIndex(function (x) { return x.id === r.id; });
        if (i >= 0) D[tabela][i] = r; else D[tabela].push(r);
        tocou();
      });
      return { maior: maior, n: (linhas || []).length };
    });
  }
  function sincronizar() {
    if (!nuvemConfigurada() || !logado() || estado.rodando) return Promise.resolve(false);
    if (typeof navigator !== "undefined" && navigator.onLine === false) { estado.sync = "offline"; ping("Sem internet. Os dados ficam salvos neste aparelho."); return Promise.resolve(false); }
    estado.rodando = true; estado.sync = "sincronizando"; ping("Sincronizando...");
    return empurrar("vacas").then(function () { return empurrar("registros"); })
      .then(function () { return puxar("vacas"); }).then(function (a) { return puxar("registros").then(function (b) { var m = a.maior > b.maior ? a.maior : b.maior; if (m > D.lastSync) D.lastSync = m; salvar(); }); })
      .then(function () { tocou(); estado.sync = "ok"; estado.rodando = false; ping("Sincronizado"); return true; })
      .catch(function (e) { estado.rodando = false; estado.sync = "erro"; ping(e.status === 401 ? "Sessão expirada. Entre de novo." : "Não sincronizou: " + e.message); return false; });
  }


  /* ---------- exemplos (só modo local) ---------- */
  function demo() {
    function dd(n) { return iso(Date.now() - n * DIA); }
    var N = [["101", "Mimosa", "Holandesa", 14, 150], ["102", "Estrela", "Girolando", 12, 120], ["103", "Bonita", "Jersey", 11, 90], ["104", "Jade", "Holandesa", 8, 320], ["105", "Pintada", "Girolando", 13, 200], ["106", "Fortuna", "Holandesa", 15, 110], ["107", "Lua", "Girolando", 10, 80]], V = [];
    N.forEach(function (n) { V.push(vacaAdd({ brinco: n[0], nome: n[1], raca: n[2], ultimo_parto: dd(n[4]) }).vaca); });
    var seca = vacaAdd({ brinco: "108", nome: "Dora", raca: "Jersey", ultimo_parto: dd(400) }).vaca; vacaStatus(seca.id, "seca");
    for (var d = 21; d >= 0; d--) {
      V.forEach(function (v, i) {
        if (v.nome === "Lua" && d <= 3) return;
        ["manha", "tarde"].forEach(function (t, k) {
          if (d === 0 && k === 1) return;
          var base = N[i][3] * (k ? 0.85 : 1), var_ = ((i * 7 + d * 3 + k) % 5 - 2) * 0.5, f = (v.nome === "Fortuna" && d >= 1 && d <= 3) ? 0.62 : 1;
          regAdd({ tipo: "ordenha", vaca: v.id, data: dd(d), turno: t, litros: Math.round((base * f + var_) * 10) / 10 });
        });
      });
    }
    for (var e = 20; e >= 0; e -= 2) { var l = 0; for (var j = e; j < e + 2; j++) { var s = calc().dia[dd(j)]; l += s || 0; } if (l > 0) regAdd({ tipo: "entrega", data: dd(e), litros: Math.round(l * 0.95), valor: Math.round(l * 0.95 * 2.35 * 100) / 100 }); }
    regAdd({ tipo: "despesa", data: dd(20), categoria: "Ração e silagem", valor: 2900, descricao: "Silagem e concentrado" }); regAdd({ tipo: "despesa", data: dd(12), categoria: "Mão de obra", valor: 1800 });
    regAdd({ tipo: "despesa", data: dd(8), categoria: "Energia", valor: 380 }); regAdd({ tipo: "despesa", data: dd(5), categoria: "Sanidade e medicamentos", valor: 260, descricao: "Vacinas e vermífugo" });
    D.cfg.nome = D.cfg.nome || "Sítio Boa Vista"; salvar();
  }
  function limparTudo() { D = novo(); tocou(); salvar(); }

  return { RACAS: RACAS, CATD: CATD, ROLES: ROLES, AV_QUEDA: AV_QUEDA, AV_SEM: AV_SEM, AV_DEL: AV_DEL, esc: esc, hoje: hoje, valida: valida, dataBr: dataBr, curta: curta, num: num, rs: rs, fmt: fmt, pct: pct, mais: mais, dias: dias, mesNome: mesNome,
    D: function () { return D; }, salvar: salvar, estado: estado, perfil: perfil, role: role, pode: pode, nuvemConfigurada: nuvemConfigurada, logado: logado, modo: modo, setModo: setModo,
    vacas: vacas, vaca: vaca, ords: ords, pos: pos, serie: serie, painel: painel, meses: meses, mes: mes, alertas: alertas,
    vacaAdd: vacaAdd, vacaUpd: vacaUpd, vacaStatus: vacaStatus, parto: parto, vacaDel: vacaDel, regAdd: regAdd, regDel: regDel, csvVacas: csvVacas, csvRegistros: csvRegistros,
    entrar: entrar, criarConta: criarConta, sair: sair, sincronizar: sincronizar, pendentes: pendentes, demo: demo, limparTudo: limparTudo, onEstado: null,
    exportar: function () { return JSON.stringify({ cfg: D.cfg, vacas: D.vacas, registros: D.registros }); },
    importar: function (t) { var x = JSON.parse(t); if (!x || !Array.isArray(x.vacas) || !Array.isArray(x.registros)) throw new Error("arquivo inválido"); D.vacas = x.vacas; D.registros = x.registros; D.cfg = x.cfg || D.cfg; D.outbox = []; D.vacas.forEach(function (a) { marca("vacas", a.id); }); D.registros.forEach(function (e) { marca("registros", e.id); }); tocou(); salvar(); } };
})();
