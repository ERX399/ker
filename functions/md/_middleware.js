export const onRequest = async context => {
  const url = new URL(context.request.url)
  const path = url.pathname

  if (
    context.request.method !== 'GET' ||
    path.startsWith('/md/api/') ||
    path.startsWith('/md/assets/') ||
    path === '/md/icon.svg' ||
    path === '/md/favicon.svg' ||
    path === '/md' ||
    path === '/md/' ||
    path === '/md/index.html'
  ) {
    return context.next()
  }

  const accept = context.request.headers.get('accept') || ''
  if (!accept.includes('text/html')) return context.next()

  return context.env.ASSETS.fetch(new Request(new URL('/md/', url), context.request))
}
