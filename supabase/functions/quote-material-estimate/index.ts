import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})

interface EstimateRequest {
  quoteId: string
}

interface CatalogMaterial {
  id: string
  name: string
  category: string | null
  unit: string
  description: string | null
  base_price: number | null
  discount_price: number | null
  is_discounted: boolean | null
}

const catalogUnitRate = (material: CatalogMaterial | null | undefined) => {
  if (!material) return 0
  if (material.is_discounted && material.discount_price != null && Number.isFinite(Number(material.discount_price))) {
    return Math.max(0, Math.round(Number(material.discount_price) * 100) / 100)
  }
  if (material.base_price != null && Number.isFinite(Number(material.base_price))) {
    return Math.max(0, Math.round(Number(material.base_price) * 100) / 100)
  }
  return 0
}

interface ModelMaterial {
  material_name: string
  category: string
  quantity: number
  unit: string
  notes: string
  related_quote_items: string[]
}

interface ModelResult {
  materials: ModelMaterial[]
  assumptions: string[]
}

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const tokens = (value: string) => new Set(normalize(value).split(' ').filter(Boolean))

const matchMaterial = (name: string, materials: CatalogMaterial[]) => {
  const wanted = tokens(name)
  let best: CatalogMaterial | null = null
  let bestScore = 0
  for (const material of materials) {
    const candidate = tokens(material.name)
    const score = [...wanted].filter((token) => candidate.has(token)).length / Math.max(wanted.size, candidate.size)
    if (score > bestScore) {
      bestScore = score
      best = material
    }
  }
  return bestScore >= 0.45 ? best : null
}

function readProviderText(providerResult: {
  output_text?: unknown
  output?: Array<{ type?: string; content?: Array<{ type?: string; text?: unknown }> }>
}) {
  if (typeof providerResult.output_text === 'string' && providerResult.output_text.trim()) {
    return providerResult.output_text
  }
  const parts: string[] = []
  for (const item of providerResult.output || []) {
    for (const content of item.content || []) {
      if (content.type === 'output_text' && typeof content.text === 'string') parts.push(content.text)
    }
  }
  return parts.join('')
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders })

  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
    const token = req.headers.get('Authorization')?.replace('Bearer ', '')
    if (!token) return json({ error: 'Authentication required' }, 401)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const openAiKey = Deno.env.get('OPENAI_API_KEY')
    if (!supabaseUrl || !anonKey) return json({ error: 'Service unavailable' }, 503)

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    })
    const { data: userData, error: userError } = await userClient.auth.getUser(token)
    if (userError || !userData.user) return json({ error: 'Authentication required' }, 401)

    const body = await req.json() as EstimateRequest
    const quoteId = body.quoteId?.trim()
    if (!quoteId) return json({ error: 'Quote is required' }, 400)

    const { data: designer, error: designerError } = await userClient
      .from('designers')
      .select('id')
      .eq('user_id', userData.user.id)
      .maybeSingle()
    if (designerError || !designer) return json({ error: 'Designer access required' }, 403)

    const { data: quote, error: quoteError } = await userClient
      .from('designer_quotes')
      .select('id, designer_id, quote_number, title, description')
      .eq('id', quoteId)
      .eq('designer_id', designer.id)
      .maybeSingle()
    if (quoteError || !quote) return json({ error: 'Quote not found' }, 404)

    const { data: quoteItems, error: itemsError } = await userClient
      .from('quote_items')
      .select('id, name, description, quantity, unit, number_of_units, width, height, depth, width_unit, height_unit, depth_unit, area_sqft, pricing_mode, section, item_type')
      .eq('quote_id', quoteId)
      .order('created_at', { ascending: true })
    if (itemsError) return json({ error: 'Could not load quote items' }, 500)
    if (!quoteItems?.length) return json({ error: 'Add quotation items before estimating materials' }, 400)

    const { data: catalog, error: catalogError } = await userClient
      .from('designer_material_prices')
      .select('id, name, category, unit, description, base_price, discount_price, is_discounted')
      .eq('designer_id', designer.id)
      .eq('is_available', true)
      .order('category')
      .order('name')
    if (catalogError) return json({ error: 'Could not load material catalogue' }, 500)

    if (!openAiKey) return json({ error: 'PROVIDER_NOT_CONFIGURED', message: 'AI provider is not configured yet.' }, 503)

    const { data: configuration } = await userClient
      .from('ai_configuration')
      .select('text_model, vision_model, is_enabled')
      .eq('id', true)
      .maybeSingle()
    if (configuration && configuration.is_enabled === false) {
      return json({ error: 'PROVIDER_NOT_CONFIGURED', message: 'AI estimation is disabled.' }, 503)
    }
    const model = configuration?.text_model || configuration?.vision_model || 'gpt-4.1-mini'

    const idempotencyKey = `material-estimate:${quoteId}:${crypto.randomUUID()}`
    const { error: creditError } = await userClient.rpc('consume_ai_credit_for_estimate', {
      p_designer_id: designer.id,
      p_idempotency_key: idempotencyKey,
    })
    if (creditError) {
      const code = creditError.message.includes('STANDARD_SUBSCRIPTION_REQUIRED')
        ? 'STANDARD_SUBSCRIPTION_REQUIRED'
        : creditError.message.includes('AI_SUBSCRIPTION_REQUIRED')
          ? 'AI_SUBSCRIPTION_REQUIRED'
          : creditError.message.includes('AI_CREDITS_EXHAUSTED')
            ? 'AI_CREDITS_EXHAUSTED'
            : 'AI_GENERATION_UNAVAILABLE'
      return json({ error: code }, 403)
    }

    const prompt = [
      'You are an interior-fitout materials planner for Indian residential projects.',
      'Given a saved designer quotation with rooms, items, and measurements, produce a practical purchase list.',
      'Estimate plywood/boards as sheets when possible (assume 8x4 ft = 32 sq.ft, include about 10% wastage unless the quote already includes waste).',
      'Estimate laminates/veneers in sq.ft with wastage. Estimate hinges, channels, handles as piece or pair counts from shutters/drawers when possible.',
      'For pricing_mode=modular items, use area_sqft (and width/height/depth) as the measured area. Do not treat quantity=1 as the real area when area_sqft is present.',
      'Only derive materials from the supplied quote items. Do not invent rooms or scope that is not present.',
      'Return concise notes explaining the calculation basis for each material.',
      '',
      `Quote: ${quote.quote_number} — ${quote.title}`,
      quote.description ? `Description: ${quote.description}` : '',
      '',
      'Quote items JSON:',
      JSON.stringify(quoteItems),
      '',
      'Designer catalogue names (prefer matching these names when sensible):',
      JSON.stringify((catalog || []).map((m) => ({ name: m.name, category: m.category, unit: m.unit }))),
    ].filter(Boolean).join('\n')

    const openAiResponse = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openAiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        input: [{ role: 'user', content: [{ type: 'input_text', text: prompt }] }],
        temperature: 0.2,
        max_output_tokens: 4000,
        text: {
          format: {
            type: 'json_schema',
            name: 'quote_material_estimate',
            strict: true,
            schema: {
              type: 'object',
              additionalProperties: false,
              properties: {
                materials: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      material_name: { type: 'string' },
                      category: { type: 'string' },
                      quantity: { type: 'number' },
                      unit: { type: 'string' },
                      notes: { type: 'string' },
                      related_quote_items: { type: 'array', items: { type: 'string' } },
                    },
                    required: ['material_name', 'category', 'quantity', 'unit', 'notes', 'related_quote_items'],
                  },
                },
                assumptions: { type: 'array', items: { type: 'string' } },
              },
              required: ['materials', 'assumptions'],
            },
          },
        },
      }),
    })

    if (!openAiResponse.ok) {
      let providerError: { error?: { type?: string; message?: string } } = {}
      try { providerError = await openAiResponse.json() } catch { /* ignore */ }
      const errorType = providerError.error?.type || ''
      const errorMessage = providerError.error?.message || ''
      if (openAiResponse.status === 401) return json({ error: 'PROVIDER_AUTH_FAILED' }, 422)
      if (openAiResponse.status === 404) return json({ error: 'PROVIDER_MODEL_UNAVAILABLE' }, 422)
      if (openAiResponse.status === 429) {
        if (errorType === 'insufficient_quota' || errorMessage.includes('billing') || errorMessage.includes('no credits remaining')) {
          return json({ error: 'PROVIDER_BILLING_EXHAUSTED' }, 422)
        }
        return json({ error: 'PROVIDER_RATE_LIMITED' }, 422)
      }
      return json({ error: 'PROVIDER_REQUEST_FAILED' }, 422)
    }

    const providerResult = await openAiResponse.json()
    const outputText = readProviderText(providerResult)
    if (!outputText.trim()) return json({ error: 'INVALID_PROVIDER_RESULT' }, 422)

    const result = JSON.parse(outputText) as ModelResult
    if (!Array.isArray(result.materials) || !Array.isArray(result.assumptions)) {
      return json({ error: 'INVALID_PROVIDER_RESULT' }, 422)
    }

    const materials = result.materials
      .filter((item) => item.material_name?.trim() && Number.isFinite(item.quantity) && item.quantity >= 0)
      .map((item, index) => {
        const matched = matchMaterial(item.material_name, catalog || [])
        const quantity = Math.round(item.quantity * 100) / 100
        const unitRate = catalogUnitRate(matched)
        return {
          material_name: (matched?.name || item.material_name).trim().slice(0, 160),
          category: (matched?.category || item.category || 'General').trim().slice(0, 80),
          quantity,
          unit: (matched?.unit || item.unit || 'Nos').trim().slice(0, 40),
          unit_rate: unitRate,
          amount: Math.round(quantity * unitRate * 100) / 100,
          rate_source: matched && unitRate > 0 ? 'catalog' as const : 'manual' as const,
          notes: (item.notes || '').trim().slice(0, 500),
          catalog_material_id: matched?.id || null,
          source: 'ai' as const,
          sort_order: index,
          related_quote_items: item.related_quote_items || [],
        }
      })

    return json({
      quoteId: quote.id,
      quoteNumber: quote.quote_number,
      title: quote.title,
      model,
      assumptions: result.assumptions.map((value) => String(value).slice(0, 300)),
      materials,
      providerUsage: providerResult.usage || {},
    })
  } catch (error) {
    console.error('quote material estimate failed', error)
    return json({ error: 'Could not estimate materials' }, 500)
  }
})
