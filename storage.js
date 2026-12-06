let cloud;
const db = new Promise((resolve, reject) => {
  const request = indexedDB.open('movaeriah-studio', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('workspace');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export function configureCloudStore(services) {
  cloud = services;
}

async function readLocal(uid) {
  const connection = await db;
  return new Promise((resolve, reject) => {
    const request = connection.transaction('workspace').objectStore('workspace').get(uid);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writeLocal(uid, workspace) {
  const connection = await db;
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction('workspace', 'readwrite');
    transaction.objectStore('workspace').put(workspace, uid);
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || Error('Save was interrupted.'));
  });
}

function documentRef(uid) {
  return cloud.firestoreSdk.doc(cloud.db, 'users', uid, 'studio', 'workspace');
}

async function uploadTrack(uid, track) {
  if (track.remotePath) return track.remotePath;
  const extension = track.blob.type.split('/')[1]?.split(';')[0] || 'audio';
  const path = 'users/' + uid + '/studio/tracks/' + track.id + '.' + extension;
  const reference = cloud.storageSdk.ref(cloud.storage, path);
  await cloud.storageSdk.uploadBytes(reference, track.blob, { contentType: track.blob.type });
  track.remotePath = path;
  return path;
}

function serializableWorkspace(workspace) {
  return {
    title: workspace.title,
    profile: workspace.profile,
    cues: workspace.cues,
    favorites: workspace.favorites,
    catalog: workspace.catalog.filter(sound => !sound.blob),
    tracks: workspace.tracks.map(({ blob, ...track }) => track),
    updatedAt: new Date().toISOString()
  };
}

export async function readWorkspace(uid) {
  const local = await readLocal(uid);
  if (!cloud) return local;
  const snapshot = await cloud.firestoreSdk.getDoc(documentRef(uid));
  if (!snapshot.exists()) return local;
  const remote = snapshot.data();
  const tracks = await Promise.all((remote.tracks || []).map(async track => {
    if (!track.remotePath) return null;
    const reference = cloud.storageSdk.ref(cloud.storage, track.remotePath);
    const blob = await cloud.storageSdk.getBlob(reference);
    return { ...track, blob };
  }));
  const workspace = {
    title: remote.title || 'Untitled session',
    profile: remote.profile || '',
    cues: Array.isArray(remote.cues) ? remote.cues : [],
    favorites: Array.isArray(remote.favorites) ? remote.favorites : [],
    catalog: Array.isArray(remote.catalog) ? remote.catalog : [],
    tracks: tracks.filter(Boolean)
  };
  await writeLocal(uid, workspace);
  return workspace;
}

export async function writeWorkspace(uid, workspace) {
  await writeLocal(uid, workspace);
  if (!cloud) return;
  await Promise.all(workspace.tracks.map(track => uploadTrack(uid, track)));
  await cloud.firestoreSdk.setDoc(documentRef(uid), serializableWorkspace(workspace), { merge: true });
}

export const encodeBlob = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

export function decodeBlob(data) {
  if (typeof data !== 'string' || !/^data:[\w/+.-]*;base64,/.test(data)) throw Error('Invalid session audio.');
  const comma=data.indexOf(',');
  const type=data.slice(5,comma-7), content=data.slice(comma+1);
  if (typeof Uint8Array.fromBase64==='function') return new Blob([Uint8Array.fromBase64(content)],{type});
  const pieces=[];
  for (let i=0;i<content.length;i+=131072) {
    const part=atob(content.slice(i,i+131072)), bytes=new Uint8Array(part.length);
    for (let j=0;j<part.length;j++) bytes[j]=part.charCodeAt(j);
    pieces.push(bytes);
  }
  return new Blob(pieces,{type});
}
