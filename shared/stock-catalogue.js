// Calibrated, workbench-ready hardware SKUs stocked on the parts room shelves.
export const availableStock = Object.freeze({
  case: 'case-air',
  motherboard: 'board-a5',
  cpu: 'cpu-a5',
  cooler: 'cooler-air',
  memory: 'ram-d5',
  gpu: 'gpu-dual',
  storage: 'ssd-1',
  psu: 'psu-750',
});
export const isStockAvailable = (part) =>
  Boolean(part && (availableStock[part.category] === part.id || part.sku));
export const SHELF_PAGE_SIZE = 6;
export const stockBrand = (part) => {
  const brand = part.brand.toUpperCase();
  return brand === 'ASUS ROG' ? 'ASUS' : brand;
};
export function stockPage(catalogue, category, brand = '', query = '', page = 0) {
  const all = catalogue.filter((part) => part.category === category && isStockAvailable(part));
  const brands = [...new Set(all.map(stockBrand))].sort();
  const matches = all.filter(
    (part) =>
      (!brand || stockBrand(part) === brand) &&
      `${part.name} ${part.brand}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(matches.length / SHELF_PAGE_SIZE));
  const current = Math.max(0, Math.min(page, pages - 1));
  return {
    brands,
    total: matches.length,
    pages,
    page: current,
    parts: matches.slice(current * SHELF_PAGE_SIZE, (current + 1) * SHELF_PAGE_SIZE),
  };
}
