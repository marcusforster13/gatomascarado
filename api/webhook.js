// Recebe o aviso do Mercado Pago (Webhook "Order"), confere a order e, se paga, envia e-mails pelo Resend.
// Configure no painel do Mercado Pago: Webhooks > URL https://loja.mofl.com.br/api/webhook > evento "Order (Mercado Pago)".
// Variáveis na Vercel: MP_ACCESS_TOKEN, RESEND_API_KEY, LOJA_EMAIL. Opcional: EMAIL_FROM.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

async function send(key, id, msg) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': id },
    body: JSON.stringify(msg)
  });
  if (!r.ok) console.error('Resend', r.status, (await r.text()).slice(0, 300));
}

const layout = (title, body) => `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#18141a">
  <h1 style="font-size:24px;margin:0 0 12px">${title}</h1>${body}
  <p style="color:#5e5458;font-size:13px;margin-top:24px">Gato Mascarado · loja.mofl.com.br</p></div>`;

module.exports = async (req, res) => {
  const token = process.env.MP_ACCESS_TOKEN, key = process.env.RESEND_API_KEY, loja = process.env.LOJA_EMAIL;
  const from = process.env.EMAIL_FROM || 'Gato Mascarado <pedidos@mofl.com.br>';
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const type = b.type || req.query.type || req.query.topic;
  const id = (b.data && b.data.id) || req.query['data.id'] || req.query.id;
  if (type !== 'order' || !id || !token) return res.status(200).send('ignorado');

  try {
    const r = await fetch(`https://api.mercadopago.com/v1/orders/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) { console.error('MP order', r.status, (await r.text()).slice(0, 300)); return res.status(200).send('sem order'); }
    const o = await r.json();
    if (!(o.status === 'processed' && o.status_detail === 'accredited')) return res.status(200).send('status ' + o.status);

    const items = o.items || [];
    const prod = items.find(i => i.external_code === 'capacete-gato') || items[0] || {};
    const fr = items.find(i => i.external_code === 'frete') || {};
    const payer = o.payer || {};
    const a = payer.address || {};
    const nome = [payer.first_name, payer.last_name].filter(Boolean).join(' ');
    const envio = String(fr.title || '').replace(/^Frete Correios:\s*/, '');
    const pagto = ((o.transactions && o.transactions.payments) || [])[0] || {};
    const tabela = `<table style="border-collapse:collapse;width:100%;font-size:15px">
      <tr><td style="padding:6px 0">Capacete de gato × ${esc(prod.quantity)}</td><td style="text-align:right">${brl(prod.unit_price * (prod.quantity || 1))}</td></tr>
      <tr><td style="padding:6px 0">Frete${a.state ? ' (' + esc(a.state) + ')' : ''}</td><td style="text-align:right">${brl(fr.unit_price)}</td></tr>
      <tr><td style="padding:6px 0;border-top:1px solid #ddd"><b>Total pago</b></td><td style="text-align:right;border-top:1px solid #ddd"><b>${brl(o.total_paid_amount || o.total_amount)}</b></td></tr></table>`;
    const endHtml = a.street_name
      ? `${esc(a.street_name)}, ${esc(a.street_number)}${a.complement ? ' - ' + esc(a.complement) : ''}<br>${esc(a.neighborhood)} - ${esc(a.city)}/${esc(a.state)}<br>CEP ${esc(a.zip_code)}`
      : esc(envio);
    if (!key) { console.log('Pedido pago sem RESEND_API_KEY', o.external_reference); return res.status(200).send('ok'); }

    if (payer.email) await send(key, `cliente-${o.id}`, {
      from, to: [payer.email], reply_to: loja || undefined,
      subject: `Pedido ${o.external_reference} confirmado!`,
      html: layout(`Obrigado${payer.first_name ? ', ' + esc(payer.first_name) : ''}!`,
        `<p>Recebemos o pagamento do seu pedido <b>${esc(o.external_reference)}</b>. Sua máscara vai ser impressa e conferida em 2 a 3 dias úteis, e depois enviada pelos Correios.</p>
         ${tabela}<p><b>Endereço de entrega</b><br>${endHtml}</p>
         <p>Quando postarmos, mandamos o código de rastreio para este e-mail. Dúvidas? É só responder esta mensagem.</p>`)
    });
    if (loja) await send(key, `loja-${o.id}`, {
      from, to: [loja], reply_to: payer.email || undefined,
      subject: `Nova venda: ${prod.quantity}× capacete · ${o.external_reference}`,
      html: layout('Nova venda paga',
        `${tabela}<p><b>Enviar para</b><br>${esc(envio)}</p>
         <p>E-mail: ${esc(payer.email)}<br>Order Mercado Pago: ${esc(o.id)}${pagto.payment_method ? '<br>Pagamento: ' + esc(pagto.payment_method.type || pagto.payment_method.id) + (pagto.payment_method.installments ? ', ' + esc(pagto.payment_method.installments) + 'x' : '') : ''}</p>`)
    });
    return res.status(200).send('ok');
  } catch (e) {
    console.error(e);
    return res.status(500).send('erro');
  }
};
