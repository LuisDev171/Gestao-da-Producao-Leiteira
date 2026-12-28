(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = Leite.esc, rs = Leite.rs, fmt = Leite.fmt, pct = Leite.pct, app = $("#app");
  var S = { tab: "hoje", vid: null, form: null, lan: null, mes: Leite.hoje().slice(0, 7), q: "", toastT: null, syncT: null, auth: "entrar" };
  var ST = { lactacao: ["Em lactação", "ok"], seca: ["Seca", "amb"], baixada: ["Baixada", ""] };

  function toast(m) { var t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(S.toastT); S.toastT = setTimeout(function () { t.hidden = true; }, 3500); }
  function marca(tab) { $$("#abas button").forEach(function (b) { if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }); }
  function ir(tab) { S.tab = tab; S.vid = S.form = null; if (tab !== "lancar") S.lan = null; marca(tab); pinta(); window.scrollTo(0, 0); }
  function precisaLogin() { return Leite.nuvemConfigurada() && !Leite.logado() && Leite.modo() !== "local"; }
  function bloqueio(t) { app.innerHTML = '<div class="topo2"><h1>' + t + '</h1></div><div class="vazio"><b>Só para dono e gerente</b><p>Seu perfil lança as ordenhas. Entregas, despesas e resultado ficam com a gestão.</p></div>'; }

  function pinta() {
    $("#negocio").textContent = Leite.D().cfg.nome || (Leite.logado() ? "" : "Neste aparelho");
    var n = Leite.alertas().length, b = $("#abas [data-tab=hoje]"); b.textContent = n ? "Hoje (" + n + ")" : "Hoje";
    chip();
    if (precisaLogin()) return telaLogin();
    if (S.form) return formVaca();
    if (S.vid) return telaVaca(Leite.vaca(S.vid));
    ({ hoje: telaHoje, lancar: telaLancar, vacas: telaVacas, mes: telaMes, ajustes: telaAjustes })[S.tab]();
  }
  function chip() {
    var b = $("#sync"), e = Leite.estado;
    if (!Leite.logado()) { b.hidden = true; return; }
    var n = Leite.pendentes(), txt = e.sync === "sincronizando" ? "Sincronizando" : e.sync === "offline" ? "Sem internet" + (n ? " · " + n + " a enviar" : "") : e.sync === "erro" ? "Erro ao sincronizar" : n ? n + " a enviar" : "Sincronizado";
    b.hidden = false; b.className = "sync " + (e.sync || (n ? "offline" : "ok")); b.textContent = txt; b.title = e.msg || "";
  }
  Leite.onEstado = function () { chip(); if (!precisaLogin() && !S.form && !$("#app input:focus,#app select:focus,#app textarea:focus")) pinta(); };
  function agendaSync() { clearTimeout(S.syncT); if (Leite.logado()) S.syncT = setTimeout(function () { Leite.sincronizar(); }, 600); }

  /* ---------- login ---------- */
  function telaLogin() {
    var cria = S.auth === "criar";
    app.innerHTML = '<section class="bloco login"><h1>' + (cria ? "Criar conta do sítio" : "Entrar") + '</h1><p class="sub">' + (cria ? "A primeira conta vira Dono e cria a propriedade. Gerentes e ordenhadores são convidados depois." : "Use o e-mail e a senha que o dono cadastrou para você.") + '</p><p class="erro" id="erro" role="alert"></p>' +
      (cria ? '<label>Seu nome<input id="l-nome" autocomplete="name"></label>' : "") +
      '<label>E-mail<input id="l-email" type="email" autocomplete="username" inputmode="email"></label><label>Senha<input id="l-senha" type="password" autocomplete="' + (cria ? "new-password" : "current-password") + '"></label>' +
      '<button type="button" class="btn primary block" data-entrar>' + (cria ? "Criar conta" : "Entrar") + '</button><button type="button" class="btn leve block" data-troca>' + (cria ? "Já tenho conta" : "Primeira vez? Criar conta") + '</button><button type="button" class="btn leve block" data-local>Usar só neste aparelho</button><p class="dica">No modo "só neste aparelho" os dados não vão para a nuvem e não aparecem em outros celulares.</p></section>';
  }
  function fazLogin() {
    var em = $("#l-email").value.trim(), se = $("#l-senha").value, er = $("#erro"); er.textContent = "";
    if (!/^\S+@\S+\.\S+$/.test(em)) { er.textContent = "Digite um e-mail válido."; return; } if (se.length < 6) { er.textContent = "A senha precisa de pelo menos 6 caracteres."; return; }
    var b = $("[data-entrar]"); b.disabled = true; b.textContent = "Aguarde...";
    var p = S.auth === "criar" ? Leite.criarConta(em, se, ($("#l-nome") || {}).value) : Leite.entrar(em, se);
    p.then(function () { S.tab = "hoje"; marca("hoje"); pinta(); toast("Pronto, você está dentro."); }).catch(function (e) { er.textContent = e.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : e.message; b.disabled = false; b.textContent = S.auth === "criar" ? "Criar conta" : "Entrar"; });
  }

  /* ---------- gráfico ---------- */
  function grafico(L) {
    var mx = Math.max.apply(null, [1].concat(L.map(function (x) { return x.litros; })));
    return '<div class="graf" role="img" aria-label="Litros por dia nos últimos ' + L.length + ' dias">' + L.map(function (x, i) { return '<div class="' + (i === L.length - 1 ? "hj" : "") + '" style="height:' + Math.max(2, Math.round(x.litros / mx * 100)) + '%" title="' + Leite.curta(x.data) + ': ' + fmt(x.litros, 1) + ' L"></div>'; }).join("") + '</div><div class="graf-l">' + L.map(function (x, i) { return '<span>' + (i % 2 === (L.length - 1) % 2 ? x.data.slice(8) : "") + '</span>'; }).join("") + '</div>';
  }
  function card(t, v, cls) { return '<div class="num ' + (cls || "") + '"><b>' + v + '</b><span>' + t + '</span></div>'; }

  /* ---------- hoje ---------- */
  function telaHoje() {
    var P = Leite.painel(), A = Leite.alertas(), g = Leite.pode("editar"), vazio = !Leite.vacas().length, tit = { queda: "Produção em queda", sem: "Sem ordenha registrada", secar: "Avaliar secagem" };
    var grupo = function (k) { var L = A.filter(function (a) { return a.tipo === k; }); return L.length ? '<h2 class="sec ' + (k === "queda" ? "bad" : "") + '">' + tit[k] + '</h2>' + L.map(function (a) { return '<div class="row"><button type="button" class="item" data-vaca="' + a.vaca_id + '"><span class="tx"><b>' + esc(a.nome) + '</b><small>' + esc(a.texto) + '</small></span></button></div>'; }).join("") : ""; };
    app.innerHTML = '<section class="cards">' + card("litros hoje (até agora)", fmt(P.hoje, 1) + " L") + card("litros ontem", fmt(P.ontem, 1) + " L") + card("média por vaca (7 dias)", P.mediaVaca != null ? fmt(P.mediaVaca, 1) + " L/dia" : "—") + '</section>' +
      (vazio ? '<div class="vazio"><b>' + (g ? "Cadastre as vacas" : "Nenhuma vaca cadastrada") + '</b><p>' + (g ? "Cadastre as vacas em lactação e lance a ordenha de cada turno. O app mostra a produção, avisa quando uma vaca cai e calcula o custo por litro." : "Peça ao dono ou gerente para cadastrar as vacas.") + '</p>' + (g ? '<div class="bt" style="justify-content:center"><button type="button" class="btn primary" data-tab="vacas">Cadastrar vacas</button>' + (Leite.logado() ? "" : '<button type="button" class="btn" data-demo>Ver com exemplos</button>') + '</div>' : "") + '</div>' :
        '<section class="bloco"><h2>Produção nos últimos 14 dias</h2>' + grafico(Leite.serie(14)) + '<p class="dica">O último dia é hoje e ainda pode estar incompleto. ' + P.lactacao + (P.lactacao === 1 ? ' vaca em lactação, ' : ' vacas em lactação, ') + P.secas + (P.secas === 1 ? ' seca.' : ' secas.') + '</p></section>' +
        (A.length ? grupo("queda") + grupo("sem") + grupo("secar") : '<div class="vazio"><b>Sem alertas</b><p>Nenhuma vaca em queda, sem ordenha registrada ou passando da hora de secar.</p></div>'));
  }

  /* ---------- lançar ---------- */
  function telaLancar() {
    var g = Leite.pode("financeiro"), r = S.lan || {}, tipo = r.tipo || "ordenha"; if (tipo !== "ordenha" && !g) tipo = "ordenha";
    var act = Leite.vacas({ status: "lactacao" }), v = function (k, d) { return esc(r[k] == null ? (d || "") : r[k]); };
    var form = "";
    if (tipo === "ordenha") {
      form = '<div class="seg"><button type="button" data-turno="manha" aria-pressed="' + ((r.turno || "manha") === "manha") + '">Manhã</button><button type="button" data-turno="tarde" aria-pressed="' + (r.turno === "tarde") + '">Tarde</button></div>' +
        '<label>Vaca<select id="a-vaca"><option value="">Total do tanque (sem separar por vaca)</option>' + act.map(function (x) { return '<option value="' + x.id + '"' + (r.vaca === x.id ? " selected" : "") + '>' + esc(x.brinco) + (x.nome ? " · " + esc(x.nome) : "") + '</option>'; }).join("") + '</select></label>' +
        '<label>Litros<input id="a-litros" inputmode="decimal" value="' + v("litros") + '" autocomplete="off"></label>';
    } else if (tipo === "entrega") {
      form = '<label>Litros entregues<input id="a-litros" inputmode="decimal" value="' + v("litros") + '"></label><label>Valor recebido (R$)<input id="a-valor" inputmode="decimal" value="' + v("valor") + '"></label><label>Observação<input id="a-obs" maxlength="200" value="' + v("obs") + '" placeholder="Ex.: laticínio, período"></label>';
    } else {
      form = '<label>Categoria<select id="a-cat">' + Leite.CATD.map(function (c) { return '<option' + (r.categoria === c ? " selected" : "") + '>' + c + '</option>'; }).join("") + '</select></label><label>Valor (R$)<input id="a-valor" inputmode="decimal" value="' + v("valor") + '"></label><label>Descrição<input id="a-desc" maxlength="100" value="' + v("descricao") + '"></label>';
    }
    app.innerHTML = '<div class="topo2"><h1>Lançar</h1></div><section class="bloco"><p class="erro" id="erro" role="alert"></p>' +
      (g ? '<div class="seg"><button type="button" data-ltipo="ordenha" aria-pressed="' + (tipo === "ordenha") + '">Ordenha</button><button type="button" data-ltipo="entrega" aria-pressed="' + (tipo === "entrega") + '">Entrega</button><button type="button" data-ltipo="despesa" aria-pressed="' + (tipo === "despesa") + '">Despesa</button></div>' : "") +
      '<label>Data<input id="a-data" type="date" value="' + v("data", Leite.hoje()) + '" max="' + Leite.hoje() + '"></label>' + form + '<button type="button" class="btn primary block" data-salvarreg>' + (tipo === "ordenha" ? "Salvar e ir para a próxima vaca" : "Salvar lançamento") + '</button></section>';
    var campo = $("#a-litros"); if (campo && tipo === "ordenha" && r.foco) campo.focus();
  }
  function lerReg() {
    var g = function (i) { var e = $(i); return e ? e.value : undefined; }, t = $("[data-turno][aria-pressed=true]"), r = S.lan || {};
    return { tipo: r.tipo || "ordenha", data: g("#a-data"), turno: t ? t.dataset.turno : (r.turno || "manha"), vaca: g("#a-vaca"), litros: g("#a-litros"), valor: g("#a-valor"), categoria: g("#a-cat"), descricao: g("#a-desc"), obs: g("#a-obs") };
  }
  function guardaLan() { if (S.tab === "lancar" && $("#a-data")) { var x = lerReg(); S.lan = x; } }

  /* ---------- vacas ---------- */
  function listaVacas() {
    var q = S.q.trim().toLowerCase(), L = Leite.vacas().filter(function (v) { return !q || v.brinco.toLowerCase().indexOf(q) >= 0 || (v.nome || "").toLowerCase().indexOf(q) >= 0; });
    return L.length ? L.map(function (v) { var p = Leite.pos(v.id), s = ST[v.status]; return '<div class="row"><button type="button" class="item" data-vaca="' + v.id + '"><span class="tx"><b>' + esc(v.brinco) + (v.nome ? " · " + esc(v.nome) : "") + '</b><small>' + esc(v.raca) + (p.del != null ? " · " + p.del + " dias em lactação" : "") + '</small></span><span class="tx" style="flex:none;text-align:right"><span class="tag ' + s[1] + '">' + s[0] + '</span><small>' + (p.media7 != null && v.status === "lactacao" ? fmt(p.media7, 1) + " L/dia" : "") + '</small></span></button></div>'; }).join("") : '<div class="vazio"><p>Nenhuma vaca encontrada.</p></div>';
  }
  function telaVacas() {
    var g = Leite.pode("editar"), vazio = !Leite.vacas().length;
    app.innerHTML = '<div class="topo2"><h1>Vacas</h1>' + (g ? '<button type="button" class="btn primary" data-novavaca>Nova vaca</button>' : "") + '</div>' +
      (vazio ? '<div class="vazio"><b>' + (g ? "Cadastre a primeira vaca" : "Nenhuma vaca cadastrada") + '</b><p>' + (g ? "Informe o brinco e a data do último parto. O app calcula os dias em lactação." : "Peça ao dono ou gerente para cadastrar as vacas.") + '</p>' + (g ? '<div class="bt" style="justify-content:center"><button type="button" class="btn primary" data-novavaca>Nova vaca</button>' + (Leite.logado() ? "" : '<button type="button" class="btn" data-demo>Ver com exemplos</button>') + '</div>' : "") + '</div>' :
        '<div class="busca2"><input id="busca" type="search" placeholder="Buscar brinco ou nome" value="' + esc(S.q) + '" aria-label="Buscar"></div><div id="lista">' + listaVacas() + '</div>');
  }
  function telaVaca(v) {
    if (!v || v.deleted) { S.vid = null; return pinta(); }
    var p = Leite.pos(v.id), g = Leite.pode("editar"), O = Leite.ords(v.id).slice().reverse(), s = ST[v.status];
    app.innerHTML = '<div class="bar"><button type="button" class="btn" data-voltar>← Voltar</button></div><section class="bloco cab"><div class="topo2"><h1>' + esc(v.brinco) + (v.nome ? " · " + esc(v.nome) : "") + '</h1><span class="tag ' + s[1] + '">' + s[0] + '</span></div><p>' + esc(v.raca) + (v.ultimo_parto ? " · último parto " + Leite.dataBr(v.ultimo_parto) : "") + '</p>' + (v.obs ? '<p>' + esc(v.obs) + '</p>' : "") + '</section>' +
      '<section class="cards">' + card("média 7 dias", p.media7 != null ? fmt(p.media7, 1) + " L/dia" : "—") + card("média 30 dias", p.media30 != null ? fmt(p.media30, 1) + " L/dia" : "—") + card("dias em lactação", p.del != null ? p.del : "—", p.del > Leite.AV_DEL ? "bad" : "") + '</section>' +
      (p.queda != null ? '<div class="faixa">A produção caiu ' + pct(p.queda) + ' nos últimos 3 dias em relação à semana anterior.</div>' : "") +
      '<section class="bloco"><h2>Últimos 14 dias</h2>' + grafico(Leite.serie(14, v.id)) + '</section>' +
      (g ? '<section class="bloco"><h2>Registrar parto</h2><label>Data do parto<input id="v-parto" type="date" value="' + Leite.hoje() + '" max="' + Leite.hoje() + '"></label><p class="erro" id="erro" role="alert"></p><button type="button" class="btn block" data-parto>Registrar parto e voltar para lactação</button></section><div class="acoes">' + (v.status === "lactacao" ? '<button type="button" class="btn" data-vst="seca">Secar a vaca</button>' : v.status === "seca" ? '<button type="button" class="btn" data-vst="lactacao">Voltar para lactação</button>' : '<button type="button" class="btn" data-vst="lactacao">Reativar</button>') + (v.status !== "baixada" ? '<button type="button" class="btn leve" data-vst="baixada">Dar baixa (vendida ou morta)</button>' : "") + '</div>' : "") +
      '<h2 class="sec" style="margin-top:18px">Ordenhas</h2>' + (O.length ? O.slice(0, 40).map(function (o) { return '<div class="row"><div class="item" style="cursor:default"><span class="tx"><b>' + fmt(o.litros, 1) + ' L · ' + (o.turno === "tarde" ? "tarde" : "manhã") + '</b><small>' + Leite.curta(o.data) + '</small></span>' + (g ? '<button type="button" class="mini" data-delreg="' + o.id + '" aria-label="Excluir esta ordenha">Excluir</button>' : "") + '</div></div>'; }).join("") : '<div class="vazio"><p>Nenhuma ordenha registrada.</p></div>') +
      (g ? '<div class="acoes" style="margin-top:14px"><button type="button" class="btn leve" data-editarvaca>Editar vaca</button><button type="button" class="btn leve perigo" data-delvaca>Excluir vaca</button></div>' : "");
  }
  function formVaca() {
    var f = S.form, v = f.id ? Leite.vaca(f.id) : null;
    app.innerHTML = '<div class="bar"><button type="button" class="btn" data-cancelar>← Voltar</button></div><section class="bloco"><h1 style="margin-bottom:12px">' + (v ? "Editar vaca" : "Nova vaca") + '</h1><p class="erro" id="erro" role="alert"></p>' +
      '<div class="dupla"><label>Brinco ou número<input id="v-brinco" maxlength="20" value="' + esc(v ? v.brinco : "") + '"></label><label>Nome<input id="v-nome" maxlength="30" value="' + esc(v ? v.nome : "") + '"></label></div>' +
      '<div class="dupla"><label>Raça<select id="v-raca">' + Leite.RACAS.map(function (r) { return '<option' + ((v ? v.raca : "Girolando") === r ? " selected" : "") + '>' + r + '</option>'; }).join("") + '</select></label><label>Último parto<input id="v-ultparto" type="date" value="' + esc(v && v.ultimo_parto ? v.ultimo_parto : "") + '" max="' + Leite.hoje() + '"></label></div>' +
      '<label>Observação<textarea id="v-obs" rows="2" maxlength="200">' + esc(v ? v.obs : "") + '</textarea></label><button type="button" class="btn primary block" data-salvarvaca>Salvar vaca</button></section>';
  }

  /* ---------- mês ---------- */
  function telaMes() {
    if (!Leite.pode("financeiro")) return bloqueio("Mês");
    var ms = Leite.meses(); if (ms.indexOf(S.mes) < 0) S.mes = ms[0]; var m = Leite.mes(S.mes), mx = 1, cats = Object.keys(m.porCat).sort(function (a, b) { return m.porCat[b] - m.porCat[a]; }); if (cats.length) mx = m.porCat[cats[0]];
    var lin = function (x) { return '<div class="row"><div class="item" style="cursor:default"><span class="tx"><b>' + (x.tipo === "entrega" ? fmt(x.litros, 0) + " L entregues" : esc(x.categoria) + (x.descricao ? " · " + esc(x.descricao) : "")) + '</b><small>' + Leite.curta(x.data) + (x.tipo === "entrega" ? " · " + rs(x.valor / x.litros) + "/L" : "") + (x.obs ? " · " + esc(x.obs) : "") + '</small></span><span class="tx" style="flex:none;text-align:right"><b>' + rs(x.valor) + '</b></span><button type="button" class="mini" data-delreg="' + x.id + '" aria-label="Excluir este lançamento">Excluir</button></div></div>'; };
    app.innerHTML = '<div class="topo2"><h1>Mês</h1></div><label>Mês<select id="fmes">' + ms.map(function (x) { return '<option value="' + x + '"' + (x === S.mes ? " selected" : "") + '>' + Leite.mesNome(x) + '</option>'; }).join("") + '</select></label>' +
      '<section class="cards">' + card("recebido pelo leite", rs(m.receita), "ok") + card("despesas", rs(m.despesa), m.despesa > m.receita ? "bad" : "") + card("resultado do mês", rs(m.resultado), m.resultado < 0 ? "bad" : "ok") + '</section>' +
      '<section class="bloco"><h2>Litros</h2><div class="lin" style="border:0;padding-top:0"><span>Produzidos (ordenhas)</span><b>' + fmt(m.litros, 0) + ' L</b></div><div class="lin"><span>Entregues ao laticínio</span><b>' + fmt(m.entregue, 0) + ' L</b></div><div class="lin"><span>Diferença</span><b>' + fmt(m.diferenca, 0) + ' L</b></div>' + (m.preco != null ? '<div class="lin"><span>Preço médio recebido</span><b>' + rs(m.preco) + '/L</b></div>' : "") + (m.custoLitro != null ? '<div class="lin"><span>Custo por litro produzido</span><b>' + rs(m.custoLitro) + '</b></div>' : "") + '<p class="dica">A diferença é leite que não foi entregue: consumo, bezerros, descarte ou entrega ainda não lançada.</p></section>' +
      (cats.length ? '<section class="bloco"><h2>Despesas por categoria</h2>' + cats.map(function (c) { return '<div class="cl"><div class="lin2"><span>' + esc(c) + '</span><b>' + rs(m.porCat[c]) + '</b></div><div class="barra r"><i style="width:' + Math.round(m.porCat[c] / mx * 100) + '%"></i></div></div>'; }).join("") + '</section>' : "") +
      (m.entregas.length ? '<h2 class="sec">Entregas</h2>' + m.entregas.map(lin).join("") : "") + (m.despesas.length ? '<h2 class="sec">Despesas</h2>' + m.despesas.map(lin).join("") : "") +
      (!m.entregas.length && !m.despesas.length ? '<div class="vazio"><p>Nenhuma entrega ou despesa neste mês. Lance em Lançar.</p></div>' : "");
  }

  /* ---------- ajustes ---------- */
  function telaAjustes() {
    var D = Leite.D(), p = Leite.perfil(), nuvem = Leite.logado(), vazio = !D.vacas.filter(function (v) { return !v.deleted; }).length;
    app.innerHTML = '<div class="topo2"><h1>Ajustes</h1></div>' +
      (nuvem ? '<section class="bloco"><h2>Conta</h2><p><b>' + esc(D.sess.user.email) + '</b></p><p>Perfil: ' + esc(Leite.ROLES[p.role] || p.role) + '</p><p class="sync-i">' + esc(Leite.estado.msg || "") + (Leite.pendentes() ? " " + Leite.pendentes() + " alteração(ões) esperando envio." : "") + '</p><div class="acoes"><button type="button" class="btn primary" data-sync>Sincronizar agora</button><button type="button" class="btn leve" data-sair>Sair</button></div></section>' :
        '<section class="bloco"><h2>Dados neste aparelho</h2><p>' + (Leite.nuvemConfigurada() ? "Você está usando só neste aparelho." : "A nuvem ainda não foi configurada. Veja o README para ligar o Supabase.") + '</p>' + (Leite.nuvemConfigurada() ? '<button type="button" class="btn block" data-entrarnuvem>Entrar na nuvem</button>' : "") + '</section>') +
      (Leite.pode("editar") && !nuvem ? '<section class="bloco"><h2>Propriedade</h2><label>Nome do sítio<input id="x-nome" maxlength="50" value="' + esc(D.cfg.nome) + '"></label><button type="button" class="btn block" data-salvarnome>Salvar nome</button></section>' : "") +
      (Leite.pode("editar") ? '<section class="bloco"><h2>Planilhas</h2><div class="acoes"><button type="button" class="btn" data-csv="vacas">Baixar vacas (CSV)</button><button type="button" class="btn" data-csv="registros">Baixar todos os lançamentos (CSV)</button></div></section>' : "") +
      (!nuvem ? '<section class="bloco"><h2>Cópia de segurança</h2><div class="acoes"><button type="button" class="btn" data-exportar>Baixar cópia dos dados</button><label class="btn" style="margin:0;cursor:pointer">Restaurar cópia<input id="x-imp" type="file" accept="application/json,.json" hidden></label>' + (vazio ? '<button type="button" class="btn leve" data-demo>Carregar exemplos</button>' : '<button type="button" class="btn leve perigo" data-limpar>Apagar tudo deste aparelho</button>') + '</div></section>' : "") +
      '<p class="dica">O app calcula médias, quedas e custo por litro a partir do que é lançado. Se uma ordenha não for lançada, a média da vaca fica menor. Lance ou por vaca ou pelo total do tanque no mesmo turno, não os dois, para não contar o leite duas vezes.</p>';
  }

  /* ---------- ações ---------- */
  function baixarArq(nome, txt, tipo) { var b = new Blob([txt], { type: tipo }), u = URL.createObjectURL(b), a = document.createElement("a"); a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 1000); }
  function proximaVaca(atual) { var L = Leite.vacas({ status: "lactacao" }); if (!L.length) return ""; var i = L.findIndex(function (x) { return x.id === atual; }); return i < 0 ? L[0].id : (L[i + 1] ? L[i + 1].id : ""); }
  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-tab],[data-vaca],[data-novavaca],[data-editarvaca],[data-delvaca],[data-delreg],[data-vst],[data-parto],[data-voltar],[data-cancelar],[data-salvarvaca],[data-salvarreg],[data-turno],[data-ltipo],[data-demo],[data-limpar],[data-exportar],[data-csv],[data-sync],[data-sair],[data-entrar],[data-troca],[data-local],[data-entrarnuvem],[data-salvarnome]"); if (!el) return;
    var d = el.dataset, r, has = function (k) { return el.hasAttribute(k); };
    if (d.tab) return ir(d.tab);
    if (d.vaca) { S.vid = d.vaca; S.tab = "vacas"; marca("vacas"); pinta(); return window.scrollTo(0, 0); }
    if (has("data-novavaca")) { S.form = {}; pinta(); return window.scrollTo(0, 0); }
    if (has("data-editarvaca")) { S.form = { id: S.vid }; pinta(); return window.scrollTo(0, 0); }
    if (has("data-voltar")) { S.vid = null; return pinta(); }
    if (has("data-cancelar")) { S.form = null; return pinta(); }
    if (d.turno) { guardaLan(); S.lan.turno = d.turno; return pinta(); }
    if (d.ltipo) { guardaLan(); var dt = S.lan.data; S.lan = { tipo: d.ltipo, data: dt }; return pinta(); }
    if (has("data-salvarvaca")) {
      var gv = function (i) { return $(i).value; }, dd = { brinco: gv("#v-brinco"), nome: gv("#v-nome"), raca: gv("#v-raca"), ultimo_parto: gv("#v-ultparto"), obs: gv("#v-obs") };
      r = S.form.id ? Leite.vacaUpd(S.form.id, dd) : Leite.vacaAdd(dd); if (r.erro) { $("#erro").textContent = r.erro; return; }
      S.form = null; S.vid = r.vaca.id; S.tab = "vacas"; marca("vacas"); pinta(); toast("Vaca salva."); return agendaSync();
    }
    if (has("data-parto")) { r = Leite.parto(S.vid, $("#v-parto").value); if (r.erro) { $("#erro").textContent = r.erro; return; } pinta(); toast("Parto registrado."); return agendaSync(); }
    if (d.vst) { if (d.vst === "baixada" && !confirm("Dar baixa nesta vaca? Ela sai das listas de lançamento.")) return; Leite.vacaStatus(S.vid, d.vst); pinta(); toast(d.vst === "seca" ? "Vaca seca." : d.vst === "baixada" ? "Baixa registrada." : "Vaca em lactação."); return agendaSync(); }
    if (has("data-delvaca")) { if (confirm("Excluir esta vaca e todas as ordenhas dela?")) { Leite.vacaDel(S.vid); S.vid = null; pinta(); toast("Vaca excluída."); agendaSync(); } return; }
    if (d.delreg) { if (confirm("Excluir este lançamento?")) { Leite.regDel(d.delreg); pinta(); toast("Lançamento excluído."); agendaSync(); } return; }
    if (has("data-salvarreg")) {
      var x = lerReg(); r = Leite.regAdd(x); if (r.erro) { $("#erro").textContent = r.erro; return; }
      if (x.tipo === "ordenha") { S.lan = { tipo: "ordenha", data: x.data, turno: x.turno, vaca: x.vaca ? proximaVaca(x.vaca) : "", foco: true }; pinta(); toast("Ordenha salva: " + fmt(r.registro.litros, 1) + " L."); }
      else { S.lan = { tipo: x.tipo, data: x.data }; pinta(); toast(x.tipo === "entrega" ? "Entrega salva." : "Despesa salva."); }
      return agendaSync();
    }
    if (has("data-demo")) { Leite.demo(); pinta(); return toast("Exemplos carregados."); }
    if (has("data-limpar")) { if (confirm("Apagar todos os dados deste aparelho? Isso não pode ser desfeito.")) { Leite.limparTudo(); pinta(); toast("Dados apagados."); } return; }
    if (has("data-exportar")) return baixarArq("leite-copia.json", Leite.exportar(), "application/json");
    if (d.csv) return baixarArq(d.csv === "vacas" ? "vacas.csv" : "lancamentos.csv", d.csv === "vacas" ? Leite.csvVacas() : Leite.csvRegistros(), "text/csv;charset=utf-8");
    if (has("data-sync")) { toast("Sincronizando..."); return Leite.sincronizar().then(function (ok) { pinta(); toast(ok ? "Sincronizado." : (Leite.estado.msg || "Não sincronizou.")); }); }
    if (has("data-sair")) { if (confirm("Sair da conta? Alterações ainda não enviadas serão perdidas neste aparelho.")) { Leite.sair(); S.vid = null; pinta(); } return; }
    if (has("data-troca")) { S.auth = S.auth === "criar" ? "entrar" : "criar"; return pinta(); }
    if (has("data-entrar")) return fazLogin();
    if (has("data-local")) { Leite.setModo("local"); S.tab = "hoje"; return pinta(); }
    if (has("data-entrarnuvem")) { Leite.setModo(""); return pinta(); }
    if (has("data-salvarnome")) { Leite.D().cfg.nome = $("#x-nome").value.trim().slice(0, 50); Leite.salvar(); pinta(); return toast("Nome salvo."); }
  });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.id === "fmes") { S.mes = t.value; return pinta(); }
    if (t.id === "x-imp" && t.files && t.files[0]) { var fr = new FileReader(); fr.onload = function () { try { Leite.importar(fr.result); pinta(); toast("Cópia restaurada."); } catch (er) { toast("Arquivo inválido."); } }; fr.readAsText(t.files[0]); }
  });
  document.addEventListener("input", function (e) { if (e.target.id === "busca") { S.q = e.target.value; $("#lista").innerHTML = listaVacas(); } });
  document.addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.target.id === "l-senha" || e.target.id === "l-email")) { e.preventDefault(); fazLogin(); } if (e.key === "Enter" && e.target.id === "a-litros" && S.tab === "lancar") { e.preventDefault(); var b = $("[data-salvarreg]"); if (b) b.click(); } });
  window.addEventListener("online", function () { Leite.sincronizar(); });
  setInterval(function () { if (!S.form && S.tab !== "lancar") Leite.sincronizar(); }, 60000);
  ir("hoje"); if (Leite.logado()) Leite.sincronizar();
})();
