import { routeApi } from '../../../worker/index.js'

export const onRequestGet = context => routeApi(context.request, new URL(context.request.url), context)
