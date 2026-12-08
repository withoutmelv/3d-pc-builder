import { createReadStream } from 'node:fs';
import { listParts, getPart } from '../service/parts.js';
import { queryAssets, getAsset, getAssetModelFile } from '../service/assets.js';
import { ok } from '../errors/index.js';

export function controllers() {
  return {
    parts: async (req) => ok(listParts(req.query)),
    part: async (req) => ok(getPart(req.params.id)),
    assets: async (req) =>
      ok(
        queryAssets({
          category: req.query.category || 'all',
          q: req.query.q || '',
          page: req.query.page ? Number(req.query.page) : 1,
          pageSize: req.query.pageSize ? Number(req.query.pageSize) : 48,
        }),
      ),
    asset: async (req) => ok(getAsset(req.params.id)),
    assetModel: async (req, reply) => {
      const file = getAssetModelFile(req.params.id, req.query.quality || 'low');
      if (req.headers['if-none-match'] === file.etag) {
        return reply.code(304).send();
      }
      reply
        .header('Content-Type', file.contentType)
        .header('Content-Length', String(file.size))
        .header('ETag', file.etag)
        .header('Cache-Control', 'public, no-cache');
      return reply.send(createReadStream(file.filePath));
    },
  };
}
