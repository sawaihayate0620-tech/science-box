// v404: 試用環境（staging）の判定。本番と間違えないための表示だけに使う。
export function isStagingHostname(hostname: string): boolean {
  return hostname.startsWith('science-box-system-staging.');
}
