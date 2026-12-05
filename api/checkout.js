// Cria o pagamento no Mercado Pago (Checkout Pro via API de Orders) com produto + frete.
// Precisa da variável de ambiente MP_ACCESS_TOKEN na Vercel (Access Token de produção do Mercado Pago).

const { restantes } = require('./_estoque');
const PRECO = 49.90;
const PRODUTO = 'Capacete de gato com orelhas (PLA preto fosco)';
const FRETE = { RJ: 18, SP: 25, MG: 25, ES: 25, PR: 32, SC: 32, RS: 32, MS: 32, MT: 32, GO: 32, DF: 32 };
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

const txt = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);
const money = n => (Math.round(n * 100) / 100).toFixed(2);

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token) return res.status(500).json({ error: 'Pagamento ainda não configurado' });

  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const q = Math.max(1, Math.min(10, parseInt(b.q, 10) || 1));
  const uf = txt(b.uf, 2).toUpperCase();
  const cep = txt(b.cep, 9).replace(/\D/g, '');
  const tel = txt(b.tel, 20).replace(/\D/g, '');
  const d = {
    nome: txt(b.nome, 80), email: txt(b.email, 120), rua: txt(b.rua), num: txt(b.num, 20),
    comp: txt(b.comp, 60), bairro: txt(b.bairro, 60), cidade: txt(b.cidade, 60)
  };
  if (!UFS.includes(uf) || cep.length !== 8 || tel.length < 10 || !d.nome || !d.rua || !d.num || !d.bairro || !d.cidade || !/^\S+@\S+\.\S+$/.test(d.email)) {
    return res.status(400).json({ error: 'Dados incompletos' });
  }

  // edição limitada: não deixa vender mais do que o que resta
  try {
    const sobra = await restantes(token);
    if (sobra <= 0) return res.status(409).json({ error: 'Esgotado', restantes: 0 });
    if (q > sobra) return res.status(409).json({ error: `Só restam ${sobra}`, restantes: sobra });
  } catch (e) { console.error('estoque', e); }

  const frete = FRETE[uf] ?? 40;
  const cepFmt = cep.slice(0, 5) + '-' + cep.slice(5);
  const cidade = d.cidade.replace(/\s*\/\s*[A-Z]{2}$/, '');
  const endereco = `${d.rua}, ${d.num}${d.comp ? ' - ' + d.comp : ''} - ${d.bairro} - ${cidade}/${uf} - CEP ${cepFmt}`;
  const pedido = 'GM' + Date.now().toString(36).toUpperCase();
  const base = `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
  const [first, ...rest] = d.nome.split(' ');

  const order = {
    type: 'online',
    processing_mode: 'manual',
    total_amount: money(PRECO * q + frete),
    external_reference: pedido,
    description: `Pedido ${pedido}`,
    payer: {
      email: d.email, first_name: first, last_name: rest.join(' ') || first,
      phone: { area_code: tel.slice(0, 2), number: tel.slice(2) },
      address: { zip_code: cep, street_name: d.rua, street_number: d.num, neighborhood: d.bairro, complement: d.comp || undefined, city: cidade, state: uf }
    },
    items: [
      { title: PRODUTO, unit_price: money(PRECO), quantity: q, external_code: 'capacete-gato' },
      // O endereço vai no item de frete para aparecer no detalhe da venda e no e-mail da loja.
      { title: `Frete Correios: ${d.nome}, ${endereco}, tel ${tel}`.slice(0, 250), unit_price: money(frete), quantity: 1, external_code: 'frete' }
    ],
    config: {
      statement_descriptor: 'GATOMASCARADO',
      online: { success_url: `${base}/obrigado.html`, pending_url: `${base}/obrigado.html?status=pending`, failure_url: `${base}/#comprar`, auto_return: 'approved' },
      payment_method: { max_installments: 18 }
    }
  };

  try {
    const r = await fetch('https://api.mercadopago.com/v1/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json', 'X-Idempotency-Key': pedido },
      body: JSON.stringify(order)
    });
    const j = await r.json();
    if (!r.ok || !j.checkout_url) {
      console.error('Mercado Pago', r.status, JSON.stringify(j).slice(0, 800));
      return res.status(502).json({ error: 'Falha ao criar pagamento' });
    }
    return res.status(200).json({ url: j.checkout_url, pedido });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: 'Falha ao criar pagamento' });
  }
};
