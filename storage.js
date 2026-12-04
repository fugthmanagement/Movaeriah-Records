const db = new Promise((resolve, reject) => {
  const request = indexedDB.open('movaeriah-studio', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('workspace');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export async function readWorkspace(uid) {
  const connection = await db;
  return new Promise((resolve, reject) => {
    const request = connection.transaction('workspace').objectStore('workspace').get(uid);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function writeWorkspace(uid, workspace) {
  const connection = await db;
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction('workspace', 'readwrite');
    transaction.objectStore('workspace').put(workspace, uid);
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || Error('Save was interrupted.'));
  });
}

export const encodeBlob = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

export function decodeBlob(data) {
  if (typeof data !== 'string' || !/^data:[\w/+.-]*;base64,/.test(data)) throw Error('Invalid session audio.');
  const [header, content] = data.split(',');
  return new Blob([Uint8Array.from(atob(content), character => character.charCodeAt(0))],
    {type: header.slice(5, -7)});
}
