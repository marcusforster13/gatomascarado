// GET /api/estoque -> { total: 100, restantes: N }
const { TOTAL, restantes } = require('./_estoque');

module.exports = async (req, res) => {
  const token = process.env.MP_ACCESS_TOKEN;
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=120');
  if (!token) return res.status(200).json({ total: TOTAL, restantes: TOTAL });
  try {
    return res.status(200).json({ total: TOTAL, restantes: await restantes(token) });
  } catch (e) {
    console.error(e);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ total: TOTAL, restantes: null });
  }
};
