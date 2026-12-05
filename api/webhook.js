// Recebe o aviso do Mercado Pago, confere o pagamento e, se aprovado, envia e-mails pelo Resend.
// Variáveis na Vercel: MP_ACCESS_TOKEN, RESEND_API_KEY, LOJA_EMAIL (seu e-mail para receber os pedidos)
// Opcional: EMAIL_FROM (padrão "Gato Mascarado <pedidos@mofl.com.br>")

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

function layout(title, body) {
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#18141a">
  <h1 style="font-size:24px;margin:0 0 12px">${title}</h1>${body}
  <p style="color:#5e5458;font-size:13px;margin-top:24px">Gato Mascarado · loja.mofl.com.br</p></div>`;
}

module.exports = async (req, res) => {
  const token = process.env.MP_ACCESS_TOKEN, key = process.env.RESEND_API_KEY, loja = process.env.LOJA_EMAIL;
  const from = process.env.EMAIL_FROM || 'Gato Mascarado <pedidos@mofl.com.br>';
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const type = b.type || b.topic || req.query.type || req.query.topic;
  const id = (b.data && b.data.id) || req.query['data.id'] || req.query.id;
  if (type !== 'payment' || !id || !token) return res.status(200).send('ignorado');

  try {
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) { console.error('MP payment', r.status); return res.status(200).send('sem pagamento'); }
    const p = await r.json();
    if (p.status !== 'approved') return res.status(200).send('status ' + p.status);
    const m = p.metadata || {};
    const end = `${m.rua}, ${m.num}${m.comp ? ' - ' + m.comp : ''}<br>${m.bairro} - ${m.cidade}<br>CEP ${m.cep}`;
    const linhas = `<table style="border-collapse:collapse;width:100%;font-size:15px">
      <tr><td style="padding:6px 0">Capacete de gato × ${esc(m.quantidade)}</td><td style="text-align:right">${brl(49.9 * (m.quantidade || 1))}</td></tr>
      <tr><td style="padding:6px 0">Frete (${esc(m.uf)})</td><td style="text-align:right">${brl(m.frete)}</td></tr>
      <tr><td style="padding:6px 0;border-top:1px solid #ddd"><b>Total pago</b></td><td style="text-align:right;border-top:1px solid #ddd"><b>${brl(p.transaction_amount)}</b></td></tr></table>`;
    if (!key) { console.log('Pedido aprovado sem RESEND_API_KEY', m.pedido); return res.status(200).send('ok'); }

    if (m.email) await send(key, `cliente-${p.id}`, {
      from, to: [m.email], reply_to: loja || undefined,
      subject: `Pedido ${m.pedido} confirmado!`,
      html: layout(`Obrigado, ${esc(String(m.nome || '').split(' ')[0])}!`,
        `<p>Recebemos o pagamento do seu pedido <b>${esc(m.pedido)}</b>. Sua máscara vai ser impressa e conferida em 2 a 3 dias úteis, e depois enviada pelos Correios.</p>
         ${linhas}<p><b>Endereço de entrega</b><br>${esc(end).replace(/&lt;br&gt;/g, '<br>')}</p>
         <p>Quando postarmos, mandamos o código de rastreio para este e-mail. Dúvidas? É só responder esta mensagem.</p>`)
    });
    if (loja) await send(key, `loja-${p.id}`, {
      from, to: [loja], reply_to: m.email || undefined,
      subject: `Nova venda: ${m.quantidade}× capacete · ${m.pedido}`,
      html: layout('Nova venda aprovada',
        `${linhas}<p><b>Enviar para</b><br>${esc(m.nome)}<br>${esc(end).replace(/&lt;br&gt;/g, '<br>')}</p>
         <p>Celular: ${esc(m.tel)}<br>E-mail: ${esc(m.email)}<br>Pagamento Mercado Pago: ${esc(p.id)} (${esc(p.payment_type_id)}, ${esc(p.installments)}x)</p>`)
    });
    return res.status(200).send('ok');
  } catch (e) {
    console.error(e);
    return res.status(500).send('erro');
  }
};
