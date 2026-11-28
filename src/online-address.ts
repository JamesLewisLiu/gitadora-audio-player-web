export const onlineFileExtension = /\.(ifs|bin|va3|sq3)$/i;
export const validOnlinePathSegment = (name: string) => !!name && name !== '.' && name !== '..' && !/[/\\\x00-\x1f]/.test(name);

export function onlineUrl(value: string) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new TypeError();
  url.hash = '';
  return url;
}

export function onlineFileName(url: URL) {
  const name = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf('/') + 1));
  if (!onlineFileExtension.test(name)) return;
  if (!validOnlinePathSegment(name)) throw new TypeError();
  return name;
}
