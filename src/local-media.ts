// Keep chapter files in IndexedDB; localStorage only stores the release metadata.
// This lets local previews hold full chapters without its old 2 MB file limit.
let database:Promise<IDBDatabase>|null=null;
function openDatabase(){
 if(!database)database=new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('fox-media-files',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('files');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>{database=null;reject(new Error('Browser file storage could not be opened.'));};
 });
 return database;
}
export async function saveLocalFile(file:File){
 const db=await openDatabase();
 const key=`${crypto.randomUUID()}-${file.name.replace(/[^a-z0-9._-]/gi,'-')}`;
 await new Promise<void>((resolve,reject)=>{
  const transaction=db.transaction('files','readwrite');
  transaction.objectStore('files').put(file,key);
  transaction.oncomplete=()=>resolve();
  transaction.onerror=transaction.onabort=()=>reject(new Error('Browser storage is full or unavailable. Try smaller images or connect live storage.'));
 });
 return `local://media/${key}`;
}
export async function loadLocalFile(uri:string){
 const db=await openDatabase();
 return new Promise<Blob|null>((resolve,reject)=>{
  const request=db.transaction('files','readonly').objectStore('files').get(uri.slice('local://media/'.length));
  request.onsuccess=()=>resolve(request.result??null);
  request.onerror=()=>reject(new Error('A locally saved file could not be opened.'));
 });
}
