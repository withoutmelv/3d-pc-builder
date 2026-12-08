import { controllers } from '../controller/index.js';
import { categories } from '../service/parts.js';
import { ASSET_CATEGORY_IDS } from '../../../shared/asset-catalog.js';

const id = { type: 'string', minLength: 1, maxLength: 100 };
const params = {
  type: 'object',
  required: ['id'],
  properties: { id },
  additionalProperties: false,
};

export function routes(app) {
  const c = controllers();
  app.get(
    '/api/parts',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            category: { type: 'string', enum: categories },
            q: { type: 'string', maxLength: 100 },
          },
          additionalProperties: false,
        },
      },
    },
    c.parts,
  );
  app.get('/api/parts/:id', { schema: { params } }, c.part);
  app.get(
    '/api/assets',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            category: { type: 'string', enum: ['all', ...ASSET_CATEGORY_IDS] },
            q: { type: 'string', maxLength: 120 },
            page: { type: 'string', pattern: '^[1-9][0-9]{0,4}$' },
            pageSize: { type: 'string', pattern: '^[1-9][0-9]{0,2}$' },
          },
          additionalProperties: false,
        },
      },
    },
    c.assets,
  );
  app.get('/api/assets/:id', { schema: { params } }, c.asset);
  app.get(
    '/api/assets/:id/model',
    {
      schema: {
        params,
        querystring: {
          type: 'object',
          properties: {
            quality: { type: 'string', enum: ['low', 'high'] },
            v: { type: 'string', maxLength: 64 },
          },
          additionalProperties: false,
        },
      },
    },
    c.assetModel,
  );
}
