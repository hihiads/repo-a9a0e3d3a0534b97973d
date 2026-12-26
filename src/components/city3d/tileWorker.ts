import { buildMesh } from './tile';

self.onmessage = async (event: MessageEvent<{ id: string; url: string }>) => {
  const { id, url } = event.data;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    const mesh = buildMesh(await response.arrayBuffer());
    self.postMessage({ id, mesh }, { transfer: [mesh.vertices.buffer, mesh.indices.buffer, mesh.trees.buffer] });
  } catch {
    self.postMessage({ id, mesh: null });
  }
};
