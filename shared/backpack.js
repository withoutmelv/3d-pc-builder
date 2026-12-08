// Shared backpack categorization and SKU grouping logic.
export const BACKPACK_CATEGORIES = Object.freeze([
  'case',
  'motherboard',
  'cpu',
  'cooler',
  'memory',
  'gpu',
  'storage',
  'psu',
]);

export function partSku(part) {
  return part?.sku || part?.id || '';
}

export function formatSpecLine(part) {
  if (!part?.summary) return '';
  return part.summary.replace(/\s*\/\s*/g, ' · ');
}

export function buildBackpackSections(
  catalogue = [],
  { category = 'all', query = '', selection = {}, conflicts = [] } = {},
) {
  const needle = query.trim().toLowerCase();
  const conflictCats = new Set(conflicts.flatMap((c) => c.categories || []));
  const byCategory = new Map(BACKPACK_CATEGORIES.map((id) => [id, []]));

  for (const part of catalogue) {
    if (!byCategory.has(part.category)) continue;
    byCategory.get(part.category).push(part);
  }

  const categoryCounts = {};
  for (const cat of BACKPACK_CATEGORIES) {
    categoryCounts[cat] = byCategory.get(cat).length;
  }

  const targetCategories =
    category && category !== 'all' && byCategory.has(category) ? [category] : BACKPACK_CATEGORIES;

  const sections = [];
  let visibleCount = 0;

  for (const cat of targetCategories) {
    const allItems = byCategory.get(cat);
    const items = allItems
      .filter((part) => {
        if (!needle) return true;
        return `${part.name} ${part.brand || ''} ${partSku(part)} ${part.summary || ''}`
          .toLowerCase()
          .includes(needle);
      })
      .map((part) => ({
        ...part,
        sku: partSku(part),
        equipped: selection[cat] === part.id,
        hasConflict: selection[cat] === part.id && conflictCats.has(cat),
      }));

    if (needle && items.length === 0) continue;
    visibleCount += items.length;
    sections.push({
      category: cat,
      total: allItems.length,
      equippedId: selection[cat] || null,
      hasConflict: conflictCats.has(cat),
      items,
    });
  }

  return {
    totalSkus: catalogue.filter((part) => byCategory.has(part.category)).length,
    visibleCount,
    categoryCounts,
    conflictCategories: conflictCats,
    sections,
  };
}
