/** A folder path as libraries store it: trimmed parts joined by '/'. */
export function libraryFolder(value:string){return value.trim().split('/').map(v=>v.trim()).filter(Boolean).join('/').slice(0,120);}
