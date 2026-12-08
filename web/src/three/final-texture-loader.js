import { LoadingManager } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import transcoderJS from 'three/examples/jsm/libs/basis/basis_transcoder.js?url';
import transcoderWasm from 'three/examples/jsm/libs/basis/basis_transcoder.wasm?url';

export function createFinalAssetLoader(renderer) {
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (url === 'basis_transcoder.js') return transcoderJS;
    if (url === 'basis_transcoder.wasm') return transcoderWasm;
    return url;
  });
  const textures = new KTX2Loader(manager).setWorkerLimit(2).detectSupport(renderer);
  return { loader: new GLTFLoader(manager).setKTX2Loader(textures), textures };
}
