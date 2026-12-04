import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, Plus, RefreshCw, Save, Trash2, X } from 'lucide-react';
import { vendorsForProjectLocation, type NearbyMaterialVendor } from '../data/nearbyMaterialVendors';
import { assertAiCreditsForAttempt } from '../lib/aiCredits';
import { supabase } from '../lib/supabase';

export type EstimateRow = {
  id?: string;
  material_name: string;
  category: string;
  quantity: number;
  unit: string;
  unit_rate: number;
  amount: number;
  rate_source: 'catalog' | 'manual' | 'ai_estimate';
  notes: string;
  catalog_material_id?: string | null;
  source: 'ai' | 'manual';
  sort_order: number;
};

type Props = {
  quoteId: string;
  quoteNumber: string;
  quoteTitle: string;
  designerId: string;
  onClose: () => void;
};

/** Standard 8×4 ft plywood sheet area. */
const PLYWOOD_SHEET_SQFT = 32;

const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

const lineAmount = (quantity: number, unitRate: number) => roundMoney(quantity * unitRate);

const isAreaUnit = (unit: string) => {
  const normalized = unit.trim().toLowerCase().replace(/\s+/g, '');
  return ['sq.ft', 'sqft', 'sft', 'sq.feet', 'sqfeet', 'ft2', 'ft²'].includes(normalized);
};

/** Sheets needed on the plus side: ceil(sqft / 32). Only for area (sq.ft) rows. */
const plywoodSheetCount = (quantity: number, unit: string): number | null => {
  if (!isAreaUnit(unit)) return null;
  const qty = Number(quantity) || 0;
  if (qty <= 0) return 0;
  return Math.ceil(qty / PLYWOOD_SHEET_SQFT);
};

const emptyRow = (sortOrder: number): EstimateRow => ({
  material_name: '',
  category: 'General',
  quantity: 0,
  unit: 'Nos',
  unit_rate: 0,
  amount: 0,
  rate_source: 'manual',
  notes: '',
  catalog_material_id: null,
  source: 'manual',
  sort_order: sortOrder,
});

const creditMessage = (code: string) => {
  if (code === 'STANDARD_SUBSCRIPTION_REQUIRED') return 'An active Standard subscription is required before estimating materials.';
  if (code === 'AI_SUBSCRIPTION_REQUIRED') return 'An active AI subscription is required before estimating materials.';
  if (code === 'AI_CREDITS_EXHAUSTED') return 'Your AI credits for this billing period have expired (0 remaining). Top up your AI plan or wait for the next period.';
  if (code === 'PROVIDER_NOT_CONFIGURED') return 'AI provider is not configured yet.';
  if (code === 'PROVIDER_BILLING_EXHAUSTED') return 'The OpenAI account has no billing credits remaining.';
  if (code === 'PROVIDER_RATE_LIMITED') return 'The AI provider is rate-limited. Try again in a few minutes.';
  return code || 'Could not estimate materials.';
};

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(amount);

const QuoteMaterialEstimatePanel: React.FC<Props> = ({
  quoteId,
  quoteNumber,
  quoteTitle,
  designerId,
  onClose,
}) => {
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creditWarning, setCreditWarning] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [estimateId, setEstimateId] = useState<string | null>(null);
  const [assumptions, setAssumptions] = useState<string[]>([]);
  const [rows, setRows] = useState<EstimateRow[]>([]);
  const [projectLocation, setProjectLocation] = useState<string>('');
  const [nearbyVendors, setNearbyVendors] = useState<NearbyMaterialVendor[]>([]);

  const materialsSubtotal = useMemo(
    () => roundMoney(rows.reduce((sum, row) => sum + lineAmount(row.quantity, row.unit_rate), 0)),
    [rows]
  );

  const totalPlywoodSheets = useMemo(
    () => rows.reduce((sum, row) => sum + (plywoodSheetCount(row.quantity, row.unit) || 0), 0),
    [rows]
  );

  const loadProjectLocation = useCallback(async () => {
    try {
      const { data: quote, error: quoteError } = await supabase
        .from('designer_quotes')
        .select('project_id, customer_address')
        .eq('id', quoteId)
        .maybeSingle();
      if (quoteError) throw quoteError;

      let locationLabel = String(quote?.customer_address || '').trim();
      if (quote?.project_id) {
        const { data: project } = await supabase
          .from('customers')
          .select('location, address')
          .eq('id', quote.project_id)
          .maybeSingle();
        locationLabel = String(project?.location || project?.address || locationLabel || '').trim();
      }

      setProjectLocation(locationLabel);
      setNearbyVendors(vendorsForProjectLocation(locationLabel, 3));
    } catch {
      setProjectLocation('');
      setNearbyVendors(vendorsForProjectLocation('', 3));
    }
  }, [quoteId]);

  const loadSaved = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: estimate, error: estimateError } = await supabase
        .from('quote_material_estimates')
        .select('id, assumptions')
        .eq('quote_id', quoteId)
        .maybeSingle();
      if (estimateError) throw estimateError;

      if (!estimate) {
        setEstimateId(null);
        setAssumptions([]);
        setRows([]);
        return;
      }

      const { data: items, error: itemsError } = await supabase
        .from('quote_material_estimate_items')
        .select('id, material_name, category, quantity, unit, unit_rate, amount, rate_source, notes, catalog_material_id, source, sort_order')
        .eq('estimate_id', estimate.id)
        .order('sort_order', { ascending: true });
      if (itemsError) throw itemsError;

      setEstimateId(estimate.id);
      setAssumptions(estimate.assumptions || []);
      setRows((items || []).map((item) => {
        const quantity = Number(item.quantity) || 0;
        const unitRate = Number(item.unit_rate) || 0;
        const rateSource = item.rate_source === 'catalog' || item.rate_source === 'ai_estimate' ? item.rate_source : 'manual';
        return {
          id: item.id,
          material_name: item.material_name,
          category: item.category,
          quantity,
          unit: item.unit,
          unit_rate: unitRate,
          amount: Number(item.amount) || lineAmount(quantity, unitRate),
          rate_source: rateSource,
          notes: item.notes || '',
          catalog_material_id: item.catalog_material_id,
          source: item.source === 'manual' ? 'manual' : 'ai',
          sort_order: item.sort_order,
        };
      }));
    } catch (caught: any) {
      setError(caught.message || 'Could not load saved estimate.');
    } finally {
      setLoading(false);
    }
  }, [quoteId]);

  useEffect(() => {
    void loadSaved();
    void loadProjectLocation();
  }, [loadSaved, loadProjectLocation]);

  const generate = async () => {
    if (rows.length > 0 && !window.confirm('Regenerate and replace the current material list? Unsaved edits will be lost until you save again.')) {
      return;
    }
    setGenerating(true);
    setError(null);
    setCreditWarning(null);
    setSuccess(null);
    try {
      const { notice } = await assertAiCreditsForAttempt(designerId);
      if (notice.level === 'exhausted') {
        setError(notice.message);
        return;
      }
      if (notice.level === 'low' && notice.message) {
        setCreditWarning(notice.message);
        if (!window.confirm(`${notice.message}\n\nContinue with material estimate?`)) {
          return;
        }
      }

      const { data, error: fnError } = await supabase.functions.invoke('quote-material-estimate', {
        body: { quoteId },
      });
      if (fnError) throw new Error(fnError.message || 'Could not estimate materials.');
      if (data?.error) throw new Error(creditMessage(String(data.error)));

      const materials = Array.isArray(data?.materials) ? data.materials : [];
      setAssumptions(Array.isArray(data?.assumptions) ? data.assumptions : []);
      setRows(materials.map((item: any, index: number) => {
        const quantity = Number(item.quantity) || 0;
        const unitRate = Number(item.unit_rate) || 0;
        const rateSource = item.rate_source === 'catalog' || item.rate_source === 'ai_estimate' ? item.rate_source : 'manual';
        return {
          material_name: String(item.material_name || ''),
          category: String(item.category || 'General'),
          quantity,
          unit: String(item.unit || 'Nos'),
          unit_rate: unitRate,
          amount: Number(item.amount) || lineAmount(quantity, unitRate),
          rate_source: rateSource as EstimateRow['rate_source'],
          notes: String(item.notes || ''),
          catalog_material_id: item.catalog_material_id || null,
          source: 'ai' as const,
          sort_order: index,
        };
      }));
      setSuccess('Material list generated. Review quantities and rates, then save.');
    } catch (caught: any) {
      setError(caught.message || 'Could not estimate materials.');
    } finally {
      setGenerating(false);
    }
  };

  const save = async () => {
    const cleaned = rows
      .map((row, index) => {
        const quantity = Number(row.quantity) || 0;
        const unitRate = Number(row.unit_rate) || 0;
        return {
          ...row,
          sort_order: index,
          material_name: row.material_name.trim(),
          quantity,
          unit_rate: unitRate,
          amount: lineAmount(quantity, unitRate),
        };
      })
      .filter((row) => row.material_name.length > 0);
    if (!cleaned.length) {
      setError('Add at least one material before saving.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const { data: upserted, error: upsertError } = await supabase
        .from('quote_material_estimates')
        .upsert({
          quote_id: quoteId,
          designer_id: designerId,
          status: 'saved',
          assumptions,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'quote_id' })
        .select('id')
        .single();
      if (upsertError || !upserted) throw upsertError || new Error('Could not save estimate.');

      await supabase.from('quote_material_estimate_items').delete().eq('estimate_id', upserted.id);

      const { error: insertError } = await supabase.from('quote_material_estimate_items').insert(
        cleaned.map((row) => ({
          estimate_id: upserted.id,
          catalog_material_id: row.catalog_material_id || null,
          material_name: row.material_name,
          category: row.category.trim() || 'General',
          quantity: row.quantity,
          unit: row.unit.trim() || 'Nos',
          unit_rate: row.unit_rate,
          amount: row.amount,
          rate_source: row.rate_source,
          notes: row.notes.trim() || null,
          source: row.source,
          sort_order: row.sort_order,
        }))
      );
      if (insertError) throw insertError;

      setEstimateId(upserted.id);
      setSuccess('Material estimate saved with this quotation.');
      await loadSaved();
    } catch (caught: any) {
      setError(caught.message || 'Could not save estimate.');
    } finally {
      setSaving(false);
    }
  };

  const updateRow = (index: number, patch: Partial<EstimateRow>) => {
    setRows((previous) => previous.map((row, rowIndex) => {
      if (rowIndex !== index) return row;
      const next = { ...row, ...patch };
      const quantity = Number(next.quantity) || 0;
      const unitRate = Number(next.unit_rate) || 0;
      return {
        ...next,
        quantity,
        unit_rate: unitRate,
        amount: lineAmount(quantity, unitRate),
      };
    }));
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-stone-200 px-5 py-4">
          <div>
            <h2 className="text-xl font-semibold text-[#172B45]">Material estimate</h2>
            <p className="mt-1 text-sm text-gray-500">{quoteNumber} · {quoteTitle}</p>
            <p className="mt-1 text-xs text-gray-500">Approximate purchase cost from rates × quantities. Designer-only — not the customer quotation total.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 hover:bg-gray-100" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex min-h-[240px] items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-primary-600" />
            </div>
          ) : (
            <>
              {error && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              {creditWarning && !error && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{creditWarning}</span>
                </div>
              )}
              {success && (
                <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{success}</div>
              )}

              {assumptions.length > 0 && (
                <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                  <p className="text-sm font-semibold text-amber-900">Assumptions</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800">
                    {assumptions.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              )}

              {rows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 px-6 py-12 text-center">
                  <p className="text-sm text-gray-600">No material estimate yet for this quotation.</p>
                  <button
                    type="button"
                    onClick={() => void generate()}
                    disabled={generating}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#D96C4D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#c55d40] disabled:opacity-60"
                  >
                    {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    Estimate materials
                  </button>
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto rounded-xl border border-stone-200">
                    <table className="min-w-full text-left text-sm">
                      <thead className="bg-stone-50 text-xs uppercase tracking-wide text-gray-500">
                        <tr>
                          <th className="px-3 py-3">Material</th>
                          <th className="px-3 py-3">Category</th>
                          <th className="px-3 py-3">Quantity</th>
                          <th className="px-3 py-3">Unit</th>
                          <th className="px-3 py-3" title="8×4 sheet count = ceil(sq.ft ÷ 32)">Plywood count</th>
                          <th className="px-3 py-3">Rate</th>
                          <th className="px-3 py-3">Amount</th>
                          <th className="px-3 py-3">Notes</th>
                          <th className="px-3 py-3" />
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, index) => {
                          const sheetCount = plywoodSheetCount(row.quantity, row.unit);
                          return (
                          <tr key={`${row.id || 'new'}-${index}`} className="border-t border-stone-100">
                            <td className="px-3 py-2">
                              <input
                                value={row.material_name}
                                onChange={(event) => updateRow(index, { material_name: event.target.value, source: row.source === 'ai' ? 'ai' : 'manual' })}
                                className="w-full min-w-[10rem] rounded-lg border border-gray-300 px-2 py-1.5"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                value={row.category}
                                onChange={(event) => updateRow(index, { category: event.target.value })}
                                className="w-full min-w-[8rem] rounded-lg border border-gray-300 px-2 py-1.5"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.quantity}
                                onChange={(event) => updateRow(index, { quantity: Number(event.target.value) || 0 })}
                                className="w-24 rounded-lg border border-gray-300 px-2 py-1.5"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                value={row.unit}
                                onChange={(event) => updateRow(index, { unit: event.target.value })}
                                className="w-20 rounded-lg border border-gray-300 px-2 py-1.5"
                              />
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {sheetCount === null ? (
                                <span className="text-gray-400">—</span>
                              ) : (
                                <div>
                                  <span className="font-medium text-[#172B45]">{sheetCount}</span>
                                  <span className="mt-0.5 block text-[11px] text-gray-500">sheets (8×4)</span>
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.unit_rate}
                                onChange={(event) => updateRow(index, {
                                  unit_rate: Number(event.target.value) || 0,
                                  rate_source: 'manual',
                                })}
                                className="w-28 rounded-lg border border-gray-300 px-2 py-1.5"
                              />
                              {row.rate_source === 'catalog' && (
                                <span className="mt-1 block text-[11px] text-emerald-700">Catalog</span>
                              )}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap font-medium text-[#172B45]">
                              {formatCurrency(row.amount)}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                value={row.notes}
                                onChange={(event) => updateRow(index, { notes: event.target.value })}
                                className="w-full min-w-[12rem] rounded-lg border border-gray-300 px-2 py-1.5"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <button
                                type="button"
                                onClick={() => setRows((previous) => previous.filter((_, rowIndex) => rowIndex !== index))}
                                className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                                aria-label="Remove row"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-4 flex flex-col items-end gap-1 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3">
                    <p className="text-sm text-gray-600">Estimated materials cost</p>
                    <p className="text-xl font-semibold text-[#172B45]">{formatCurrency(materialsSubtotal)}</p>
                    {totalPlywoodSheets > 0 && (
                      <p className="text-sm font-medium text-[#172B45]">
                        Plywood sheets (8×4): {totalPlywoodSheets}
                      </p>
                    )}
                    <p className="text-xs text-gray-500">
                      Sum of quantity × rate. Plywood count = ceil(sq.ft ÷ 32) for area rows.
                    </p>
                  </div>

                  {nearbyVendors.length > 0 && (
                    <section className="mt-6 border-t border-stone-200 pt-5" aria-labelledby="nearby-vendors-heading">
                      <h3 id="nearby-vendors-heading" className="text-base font-semibold text-[#172B45]">
                        Nearby vendors for these materials
                      </h3>
                      <p className="mt-1 text-sm text-gray-500">
                        {projectLocation
                          ? `Suggested near ${projectLocation}`
                          : 'Suggested nearby suppliers · based on project area when available'}
                      </p>
                      <div className="mt-3 overflow-hidden rounded-xl border border-stone-200">
                        {nearbyVendors.map((vendor, index) => (
                          <article
                            key={vendor.id}
                            className={`grid gap-3 px-4 py-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] ${
                              index > 0 ? 'border-t border-stone-100' : ''
                            }`}
                          >
                            <div>
                              <p className="font-semibold text-[#172B45]">{vendor.name}</p>
                              <p className="mt-0.5 text-xs text-gray-500">
                                {vendor.locality} · {vendor.specialties.join(', ')}
                              </p>
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {vendor.materials.map((material) => (
                                  <span
                                    key={`${vendor.id}-${material}`}
                                    className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-600"
                                  >
                                    {material}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div className="text-sm text-[#172B45] md:text-right">
                              <p className="text-xs text-gray-500">Contact</p>
                              <p className="font-medium">{vendor.contactName}</p>
                              <p>{vendor.phone}</p>
                            </div>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 px-5 py-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void generate()}
              disabled={generating || loading}
              className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-[#172B45] hover:bg-stone-50 disabled:opacity-60"
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {rows.length ? 'Regenerate' : 'Estimate materials'}
            </button>
            <button
              type="button"
              onClick={() => setRows((previous) => [...previous, emptyRow(previous.length)])}
              className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-[#172B45] hover:bg-stone-50"
            >
              <Plus className="h-4 w-4" />
              Add row
            </button>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || loading || rows.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-[#D96C4D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#c55d40] disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save estimate
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default QuoteMaterialEstimatePanel;
