const { isIP } = require('node:net')

function isLoopback(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  return host === 'localhost' || host.endsWith('.localhost') || host === '::1'
    || (isIP(host) === 4 && host.startsWith('127.')) || host.startsWith('::ffff:7f')
}

function webAddress(input) {
  const address = typeof input === 'string' ? input.trim() : ''
  if (!address || address.length > 4096 || /[\s\\]/u.test(address)) throw new Error('请输入有效的网址')
  const hostPort = address.match(/^(localhost|[^/:?#]+\.[^/:?#]+|\[[a-f\d:]+\]):\d+(?=[/?#]|$)/i)
  const explicitScheme = !hostPort && /^[a-z][a-z\d+.-]*:/i.test(address)
  let url
  try { url = new URL(explicitScheme ? address : 'https://' + address) }
  catch { throw new Error('请输入有效的网址') }
  if (!explicitScheme && isLoopback(url.hostname)) {
    // Parse with HTTP from the start so HTTPS's canonicalization cannot drop an explicit :443.
    url = new URL('http://' + address)
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('只支持不含登录凭据的 HTTP 或 HTTPS 地址')
  }
  return url
}

function protectedAddress(url, origins) {
  return origins.some(value => {
    try {
      const internal = new URL(value)
      return url.origin === internal.origin || (isLoopback(url.hostname) && isLoopback(internal.hostname)
        && (url.port || (url.protocol === 'https:' ? '443' : '80')) === (internal.port || (internal.protocol === 'https:' ? '443' : '80')))
    } catch { return false }
  })
}

function allowedAddress(address, origins) {
  const url = webAddress(address)
  if (protectedAddress(url, origins)) throw new Error('这个地址由 EDEN 受保护的服务使用')
  return url
}

module.exports = { allowedAddress, protectedAddress }
