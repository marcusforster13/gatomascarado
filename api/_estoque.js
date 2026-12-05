// Conta quantas máscaras já foram vendidas olhando os pagamentos aprovados no Mercado Pago.
// Não precisa de banco de dados: o Mercado Pago é a fonte da verdade.
// Quantidade de cada pagamento = (valor - frete) / preço. Como os fretes (18 a 40) são menores que o preço,
// a conta é exata: floor((valor - 18 + 0,01) / 49,90).

const TOTAL = 100;
const FORA_DO_SITE = 17; // vendidas antes da loja online (por fora). Ajuste aqui se vender mais por fora.
const PRECO = 49.90;
const FRETE_MIN = 18;
const PAGO = ['approved', 'authorized'];

let cache = { t: 0, vendidos: null };

async function vendidos(token) {
  if (cache.vendidos != null && Date.now() - cache.t < 20000) return cache.vendidos;
  const vistos = new Set();
  let total = FORA_DO_SITE;
  for (let offset = 0; offset < 2000; offset += 100) {
    const r = await fetch(`https://api.mercadopago.com/v1/payments/search?sort=date_created&criteria=desc&limit=100&offset=${offset}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!r.ok) throw new Error('MP search ' + r.status);
    const j = await r.json();
    const res = j.results || [];
    for (const p of res) {
      const ref = String(p.external_reference || '');
      if (!ref.startsWith('GM') || !PAGO.includes(p.status) || vistos.has(ref)) continue;
      vistos.add(ref);
      total += Math.max(1, Math.floor((Number(p.transaction_amount) - FRETE_MIN + 0.01) / PRECO));
    }
    if (res.length < 100) break;
  }
  cache = { t: Date.now(), vendidos: total };
  return total;
}

async function restantes(token) {
  return Math.max(0, TOTAL - await vendidos(token));
}

module.exports = { TOTAL, restantes, vendidos };
