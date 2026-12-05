import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle, ChevronDown, ChevronRight, Home, Plus, Search, Sparkles, X } from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useDesignerProfile } from '../hooks/useDesignerProfile';
import { usePlanAccess } from '../hooks/usePlanAccess';
import { supabase } from '../lib/supabase';
import QuoteItemDrawer from '../components/QuoteItemDrawer';
import QuoteRoomSection from '../components/QuoteRoomSection';
import QuoteSummaryPanel from '../components/QuoteSummaryPanel';
import QuoteTemplateSelector from '../components/QuoteTemplateSelector';
import VoiceItemInput, { VoiceAddedItem } from '../components/VoiceItemInput';
import ModularVoiceInput from '../components/ModularVoiceInput';
import { generateQuoteItemsFromTemplate, type HomeTemplate, type KitchenShape, type ScopeLevel } from '../data/quoteTemplates';
import { assertAiCreditsForAttempt } from '../lib/aiCredits';
import { calculateItem, itemRate } from '../utils/quoteItemCalculation';

export interface Material {
  id: string;
  category: string;
  name: string;
  description: string | null;
  unit: string;
  base_price: number;
  discount_price: number | null;
  is_discounted: boolean;
  brand: string | null;
  quality_grade: string;
}

export type QuoteItemType = 'material' | 'labor' | 'service' | 'other' | 'component';
export type QuoteItem = {
  id?: string;
  material_id?: string;
  item_type: QuoteItemType;
  name: string;
  description: string;
  number_of_units: number;
  quantity: number;
  unit: string;
  unit_price: number;
  discount_percent: number;
  amount: number;
  width?: number;
  height?: number;
  depth?: number;
  section: string;
  pricing_mode?: 'modular' | 'standard';
  width_unit?: 'mm' | 'inch' | 'feet';
  height_unit?: 'mm' | 'inch' | 'feet';
  depth_unit?: 'mm' | 'inch' | 'feet';
  area_sqft?: number;
  per_sqft_rate?: number;
  image_url?: string | null;
};

type Customer = { id: string; name: string; email: string; phone: string; location: string; project_name: string; property_type: string; };
type QuoteData = { title: string; description: string; quote_number: string; valid_until: string; terms_and_conditions: string; notes: string; subtotal: number; discount_amount: number; tax_rate: number; tax_amount: number; total_amount: number; items: QuoteItem[]; };
type DrawerState = { open: boolean; index: number | null; room: string };

const compressImageToDataUrl = (file: File): Promise<string> => new Promise((resolve, reject) => { if (!file.type.startsWith('image/')) { reject(new Error('Please select an image file.')); return; } if (file.size > 10 * 1024 * 1024) { reject(new Error('Image must be smaller than 10 MB.')); return; } const reader = new FileReader(); reader.onload = () => { const image = new Image(); image.onload = () => { const scale = Math.min(1, 1200 / Math.max(image.width, image.height)); const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale)); const context = canvas.getContext('2d'); if (!context) { reject(new Error('Could not process the selected image.')); return; } context.drawImage(image, 0, 0, canvas.width, canvas.height); resolve(canvas.toDataURL('image/jpeg', 0.82)); }; image.onerror = () => reject(new Error('Could not read the selected image.')); image.src = String(reader.result); }; reader.onerror = () => reject(new Error('Could not read the selected image.')); reader.readAsDataURL(file); });

const emptyItem = (room: string): QuoteItem => ({ item_type: 'material', name: '', description: '', number_of_units: 1, quantity: 1, unit: 'sq.ft', unit_price: 0, discount_percent: 0, amount: 0, section: room, pricing_mode: 'standard', width_unit: 'feet', height_unit: 'feet', depth_unit: 'feet' });

const mapDbItemToQuoteItem = (item: any): QuoteItem => {
  const pricingMode = item.pricing_mode === 'modular' ? 'modular' : 'standard';
  const area = Number(item.area_sqft) || 0;
  return calculateItem({
    id: item.id,
    material_id: item.material_id || undefined,
    item_type: item.item_type || 'material',
    name: item.name || '',
    description: item.description || '',
    number_of_units: Number(item.number_of_units) || 1,
    quantity: pricingMode === 'modular' && area > 0 ? area : Number(item.quantity) || 0,
    unit: item.unit || (pricingMode === 'modular' ? 'sq.ft' : 'Nos'),
    unit_price: Number(item.unit_price) || 0,
    discount_percent: Number(item.discount_percent) || 0,
    amount: Number(item.amount) || 0,
    width: item.width != null ? Number(item.width) : (item.length != null ? Number(item.length) : undefined),
    height: item.height != null ? Number(item.height) : (item.breadth != null ? Number(item.breadth) : undefined),
    depth: item.depth != null ? Number(item.depth) : undefined,
    section: item.section === 'on_site' ? 'On-Site Work' : (item.section || 'On-Site Work'),
    pricing_mode: pricingMode,
    width_unit: item.width_unit || 'feet',
    height_unit: item.height_unit || 'feet',
    depth_unit: item.depth_unit || 'feet',
    area_sqft: area || undefined,
    per_sqft_rate: item.per_sqft_rate != null ? Number(item.per_sqft_rate) : (pricingMode === 'modular' ? Number(item.unit_price) || 0 : undefined),
    image_url: item.image_url || null,
  });
};

const DesignerQuoteGenerator = () => {
  const navigate = useNavigate();
  const { id: projectId } = useParams();
  const [searchParams] = useSearchParams();
  const editQuoteId = searchParams.get('edit');
  const reviseQuoteId = searchParams.get('revise');
  const sourceQuoteId = editQuoteId || reviseQuoteId;
  const editingExistingDraft = Boolean(editQuoteId);
  const offline = !projectId;
  const { user } = useAuth();
  const { designer, isDesigner, loading: designerLoading } = useDesignerProfile();
  const { isProfessional } = usePlanAccess();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [walkIn, setWalkIn] = useState({ name: '', email: '', phone: '', address: '' });
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [customerLoading, setCustomerLoading] = useState(true);
  const [quoteLoading, setQuoteLoading] = useState(Boolean(sourceQuoteId));
  const [saving, setSaving] = useState(false);
  const [savingAction, setSavingAction] = useState<'draft' | 'sent' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [quoteData, setQuoteData] = useState<QuoteData>({ title: '', description: '', quote_number: `QT-${Date.now().toString().slice(-6)}`, valid_until: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0], terms_and_conditions: 'This quote is valid for 30 days from the date of issue. A 10% advance payment is required to begin work. The remaining balance is due upon completion. Any changes to the scope of work may result in additional charges.', notes: '', subtotal: 0, discount_amount: 0, tax_rate: 18, tax_amount: 0, total_amount: 0, items: [] });
  const [expandedRooms, setExpandedRooms] = useState<Record<string, boolean>>({ 'Living Room': true, 'On-Site Work': true, 'Kitchen': true });
  const [drawer, setDrawer] = useState<DrawerState>({ open: false, index: null, room: 'On-Site Work' });
  const [showSummary, setShowSummary] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  const [showVoice, setShowVoice] = useState(false);
  const [showModularVoice, setShowModularVoice] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => { if (!designerLoading && designer) { void fetchMaterials(); if (projectId) void fetchCustomer(); else setCustomerLoading(false); } }, [designer, designerLoading, projectId]);
  useEffect(() => {
    if (designerLoading || !designer || !sourceQuoteId) {
      if (!sourceQuoteId) setQuoteLoading(false);
      return;
    }
    void loadSourceQuote(sourceQuoteId, Boolean(editQuoteId));
  }, [designer, designerLoading, sourceQuoteId, editQuoteId]);
  useEffect(() => { const subtotal = quoteData.items.reduce((sum, item) => sum + (item.amount || 0), 0); const taxAmount = Math.max(0, subtotal - quoteData.discount_amount) * (quoteData.tax_rate / 100); const totalAmount = subtotal - quoteData.discount_amount + taxAmount; if (quoteData.subtotal === subtotal && quoteData.tax_amount === taxAmount && quoteData.total_amount === totalAmount) return; setQuoteData(previous => ({ ...previous, subtotal, tax_amount: taxAmount, total_amount: totalAmount })); }, [quoteData.items, quoteData.discount_amount, quoteData.tax_rate, quoteData.subtotal, quoteData.tax_amount, quoteData.total_amount]);

  const fetchCustomer = async () => { if (!projectId || !designer) return; try { setCustomerLoading(true); const { data, error: queryError } = await supabase.from('designer_customer_projects').select('*').eq('id', projectId).single(); if (queryError) throw queryError; if (!data) throw new Error('Project not found'); if (data.assigned_designer_id && data.assigned_designer_id !== designer.id) throw new Error('You do not have access to this project'); if (!data.assigned_designer_id) { const { data: share } = await supabase.from('project_shares').select('id').eq('project_id', projectId).eq('designer_email', designer.email).limit(1).maybeSingle(); if (!share) throw new Error('You do not have access to this project'); } setCustomer(data); } catch (caught) { setError(caught instanceof Error ? caught.message : 'Failed to load project'); setCustomer(null); } finally { setCustomerLoading(false); } };
  const fetchMaterials = async () => { if (!designer) return; try { setLoading(true); const { data, error: queryError } = await supabase.from('designer_material_prices').select('*').eq('designer_id', designer.id).eq('is_available', true).order('category').order('name'); if (queryError) throw queryError; if (data?.length) { setMaterials(data); return; } const { data: masterData, error: masterError } = await supabase.from('material_pricing_master').select('*').eq('is_active', true).order('category').order('name'); if (masterError) throw masterError; if (!masterData?.length) return; const inserts = masterData.map(material => ({ designer_id: designer.id, category: material.category, name: material.name, description: material.description, unit: material.unit, base_price: material.base_price, discount_price: null, is_discounted: false, brand: material.brand, quality_grade: material.quality_grade, is_available: true })); const { error: insertError } = await supabase.from('designer_material_prices').insert(inserts); if (insertError) throw insertError; const { data: refreshed, error: refreshError } = await supabase.from('designer_material_prices').select('*').eq('designer_id', designer.id).eq('is_available', true).order('category').order('name'); if (refreshError) throw refreshError; setMaterials(refreshed || []); } catch (caught) { setError(caught instanceof Error ? caught.message : 'Failed to load materials'); } finally { setLoading(false); } };

  const loadSourceQuote = async (quoteId: string, keepIdentity: boolean) => {
    if (!designer) return;
    try {
      setQuoteLoading(true);
      setError(null);
      const { data: quote, error: quoteError } = await supabase
        .from('designer_quotes')
        .select('*')
        .eq('id', quoteId)
        .eq('designer_id', designer.id)
        .maybeSingle();
      if (quoteError) throw quoteError;
      if (!quote) throw new Error('Quotation not found');
      if (keepIdentity && quote.status !== 'draft') throw new Error('Only draft quotations can be edited in place.');
      if (projectId && quote.project_id && quote.project_id !== projectId) throw new Error('This quotation belongs to another project.');

      const { data: items, error: itemsError } = await supabase
        .from('quote_items')
        .select('*')
        .eq('quote_id', quoteId)
        .order('created_at', { ascending: true });
      if (itemsError) throw itemsError;

      const mappedItems = (items || []).map(mapDbItemToQuoteItem);
      const rooms: Record<string, boolean> = {};
      mappedItems.forEach((item) => {
        rooms[item.section || 'On-Site Work'] = true;
      });

      setQuoteData({
        title: quote.title || '',
        description: quote.description || '',
        quote_number: keepIdentity ? quote.quote_number : `QT-${Date.now().toString().slice(-6)}`,
        valid_until: quote.valid_until || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
        terms_and_conditions: quote.terms_and_conditions || '',
        notes: quote.notes || '',
        subtotal: Number(quote.subtotal) || 0,
        discount_amount: Number(quote.discount_amount) || 0,
        tax_rate: Number(quote.tax_rate) || 0,
        tax_amount: Number(quote.tax_amount) || 0,
        total_amount: Number(quote.total_amount) || 0,
        items: mappedItems,
      });
      if (Object.keys(rooms).length) setExpandedRooms((previous) => ({ ...previous, ...rooms }));

      if (quote.quote_type === 'offline') {
        setWalkIn({
          name: quote.customer_name || '',
          email: quote.customer_email || '',
          phone: quote.customer_phone || '',
          address: quote.customer_address || '',
        });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Failed to load quotation for editing.');
    } finally {
      setQuoteLoading(false);
    }
  };

  const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(amount);
  const roomNames = useMemo(() => { const names: string[] = []; quoteData.items.forEach(item => { const room = item.section || 'On-Site Work'; if (!names.includes(room)) names.push(room); }); if (!names.length) names.push('On-Site Work'); return names; }, [quoteData.items]);
  const roomGroups = useMemo(() => roomNames.map(name => ({ name, items: quoteData.items.map((item, index) => ({ item, index })).filter(({ item }) => item.section === name || (name === 'On-Site Work' && (!item.section || item.section === 'on_site'))) })), [roomNames, quoteData.items]);
  const roomSubtotal = (items: { item: QuoteItem }[]) => items.reduce((sum, entry) => sum + entry.item.amount, 0);
  const setItems = (items: QuoteItem[]) => setQuoteData(previous => ({ ...previous, items: items.map(calculateItem) }));
  const updateItem = (index: number, item: QuoteItem) => { const nextItem = { ...item, section: item.section || drawer.room }; if (index >= quoteData.items.length) { setItems([...quoteData.items, nextItem]); return; } setItems(quoteData.items.map((entry, itemIndex) => itemIndex === index ? nextItem : entry)); };
  const openAdd = (room: string) => setDrawer({ open: true, index: null, room });
  const openEdit = (index: number) => setDrawer({ open: true, index, room: quoteData.items[index]?.section || 'On-Site Work' });
  const duplicateItem = (index: number) => { const copy = { ...quoteData.items[index], id: undefined, name: `${quoteData.items[index].name} (Copy)` }; const items = [...quoteData.items]; items.splice(index + 1, 0, calculateItem(copy)); setItems(items); };
  const deleteItem = (index: number) => { if (!window.confirm('Remove this item from the quotation?')) return; setItems(quoteData.items.filter((_, itemIndex) => itemIndex !== index)); };
  const deleteItemsWithoutValue = () => {
    const remaining = quoteData.items.filter(item => itemRate(item) > 0);
    const removed = quoteData.items.length - remaining.length;
    if (!removed) {
      setError('Every item already has a price.');
      return;
    }
    if (!window.confirm(`Remove ${removed} item${removed === 1 ? '' : 's'} with no price entered?`)) return;
    setError(null);
    setItems(remaining);
  };
  const renameRoom = (room: string) => { const next = window.prompt('Room name', room)?.trim(); if (!next || next === room || room === 'Modular Work') return; setItems(quoteData.items.map(item => item.section === room ? { ...item, section: next } : item)); setExpandedRooms(previous => ({ ...previous, [next]: previous[room] ?? true })); };
  const addRoom = () => { const name = window.prompt('New room name'); if (!name?.trim()) return; const room = name.trim(); setExpandedRooms(previous => ({ ...previous, [room]: true })); openAdd(room); };
  const handleTemplate = (template: HomeTemplate, selectedRooms: string[], scope: ScopeLevel, kitchenShape: KitchenShape) => { const templateItems = generateQuoteItemsFromTemplate(template, selectedRooms, scope, kitchenShape, materials.map(material => ({ id: material.id, name: material.name, category: material.category, unit: material.unit, base_price: material.base_price, discount_price: material.discount_price, is_discounted: material.is_discounted }))); setItems([...quoteData.items, ...templateItems.map(calculateItem)]); setQuoteData(previous => ({ ...previous, title: previous.title || `${template.name} Interior Quote` })); setShowTemplate(false); };
  const handleVoice = (voiceItem: VoiceAddedItem) => { setItems([...quoteData.items, calculateItem({ ...emptyItem('On-Site Work'), material_id: voiceItem.materialId, name: voiceItem.name, quantity: voiceItem.quantity, unit: voiceItem.unit, unit_price: voiceItem.unitPrice, width: voiceItem.width, height: voiceItem.height })]); setShowVoice(false); };
  const handleModularVoice = (item: { name: string; width: number; height: number; depth?: number; rate: number }) => { setItems([...quoteData.items, calculateItem({ ...emptyItem('On-Site Work'), pricing_mode: 'modular', item_type: 'other', name: item.name, width: item.width, height: item.height, depth: item.depth, unit: 'sq.ft', per_sqft_rate: item.rate })]); setShowModularVoice(false); };
  const handleUpload = async (file: File) => { setError(null); return compressImageToDataUrl(file); };
  const readSaveError = (caught: unknown) => {
    if (caught instanceof Error && caught.message) return caught.message;
    if (caught && typeof caught === 'object' && 'message' in caught && (caught as { message?: unknown }).message) {
      return String((caught as { message: unknown }).message);
    }
    return 'Failed to save quote';
  };

  const handleSave = async (status: 'draft' | 'sent') => {
    if (!designer || savingRef.current || (!offline && !customer)) return;
    try {
      savingRef.current = true;
      setSaving(true);
      setSavingAction(status);
      setError(null);
      setSuccess(null);
      if (offline && !walkIn.name.trim()) throw new Error('Customer name is required');
      if (offline && !walkIn.phone.trim()) throw new Error('Customer phone is required');
      if (offline && !/^\d{10}$/.test(walkIn.phone.trim())) throw new Error('Phone number must be exactly 10 digits');
      if (offline && walkIn.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(walkIn.email.trim())) throw new Error('Please enter a valid email address');
      if (!quoteData.title.trim()) throw new Error('Quote title is required');
      if (!quoteData.items.length) throw new Error('Add at least one item');
      if (!quoteData.valid_until) throw new Error('Valid until date is required');
      if (quoteData.items.some(item => !item.name.trim() || itemRate(item) <= 0)) throw new Error('Every item needs a name and price greater than zero');

      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session) throw new Error('Your session expired. Please sign in again and retry saving.');

      const preparedItems = quoteData.items.map(calculateItem);
      const itemRows = preparedItems.map(item => ({
        material_id: item.material_id,
        item_type: item.item_type,
        name: item.name,
        description: item.description,
        number_of_units: item.number_of_units,
        quantity: item.pricing_mode === 'modular' ? (item.area_sqft ?? item.quantity) : item.quantity,
        unit: item.unit,
        unit_price: itemRate(item),
        discount_percent: item.discount_percent,
        amount: item.amount,
        length: item.width,
        breadth: item.height,
        width: item.width,
        height: item.height,
        depth: item.depth,
        section: item.section || 'on_site',
        pricing_mode: item.pricing_mode === 'modular' ? 'modular' : 'standard',
        width_unit: item.pricing_mode === 'modular' ? item.width_unit : null,
        height_unit: item.pricing_mode === 'modular' ? item.height_unit : null,
        depth_unit: item.pricing_mode === 'modular' ? item.depth_unit : null,
        area_sqft: item.pricing_mode === 'modular' ? item.area_sqft : null,
        per_sqft_rate: item.pricing_mode === 'modular' ? item.per_sqft_rate : null,
        image_url: item.image_url || null,
      }));

      let quoteId = editQuoteId;

      if (editingExistingDraft && editQuoteId) {
        const { error: quoteError } = await supabase.from('designer_quotes').update({
          title: quoteData.title,
          description: quoteData.description,
          subtotal: quoteData.subtotal,
          discount_amount: quoteData.discount_amount,
          tax_rate: quoteData.tax_rate,
          tax_amount: quoteData.tax_amount,
          total_amount: quoteData.total_amount,
          status,
          valid_until: quoteData.valid_until,
          terms_and_conditions: quoteData.terms_and_conditions,
          notes: quoteData.notes,
          customer_name: offline ? walkIn.name.trim() : null,
          customer_email: offline ? walkIn.email.trim() || null : null,
          customer_phone: offline ? walkIn.phone.trim() : null,
          customer_address: offline ? walkIn.address.trim() || null : null,
          updated_at: new Date().toISOString(),
        }).eq('id', editQuoteId).eq('designer_id', designer.id).eq('status', 'draft');
        if (quoteError) throw quoteError;

        const { error: deleteError } = await supabase.from('quote_items').delete().eq('quote_id', editQuoteId);
        if (deleteError) throw deleteError;
      } else {
        const { data: quote, error: quoteError } = await supabase.from('designer_quotes').insert([{
          designer_id: designer.id,
          project_id: offline ? null : customer!.id,
          quote_type: offline ? 'offline' : 'project',
          customer_name: offline ? walkIn.name.trim() : null,
          customer_email: offline ? walkIn.email.trim() || null : null,
          customer_phone: offline ? walkIn.phone.trim() : null,
          customer_address: offline ? walkIn.address.trim() || null : null,
          quote_number: quoteData.quote_number,
          title: quoteData.title,
          description: quoteData.description,
          subtotal: quoteData.subtotal,
          discount_amount: quoteData.discount_amount,
          tax_rate: quoteData.tax_rate,
          tax_amount: quoteData.tax_amount,
          total_amount: quoteData.total_amount,
          status,
          valid_until: quoteData.valid_until,
          terms_and_conditions: quoteData.terms_and_conditions,
          notes: quoteData.notes,
        }]).select('id').single();
        if (quoteError) throw quoteError;
        quoteId = quote.id;
      }

      if (!quoteId) throw new Error('Could not save quotation.');

      const { error: itemsError } = await supabase.from('quote_items').insert(
        itemRows.map((item) => ({ ...item, quote_id: quoteId }))
      );
      if (itemsError) throw itemsError;

      setSuccess(offline
        ? (status === 'sent' ? 'Offline quotation saved for the walk-in customer.' : 'Offline quotation draft saved.')
        : (status === 'sent' ? 'Quote sent successfully.' : (editingExistingDraft ? 'Draft updated successfully.' : 'Draft saved successfully.')));
      setTimeout(() => navigate('/designer-quotes'), 1200);
    } catch (caught) {
      setError(readSaveError(caught));
    } finally {
      savingRef.current = false;
      setSaving(false);
      setSavingAction(null);
    }
  };

  const openAiQuote = async () => {
    if (!designer) return;
    setError(null);
    const { data: aiSub, error: aiError } = await supabase
      .from('designer_ai_subscriptions')
      .select('status, subscription_end_date')
      .eq('designer_id', designer.id)
      .maybeSingle();
    if (aiError) {
      setError('Could not check your AI credits. Please try again.');
      return;
    }
    const end = aiSub?.subscription_end_date ? new Date(aiSub.subscription_end_date) : null;
    const active = aiSub?.status === 'active' && (!end || end.getTime() > Date.now());
    if (!active) {
      setError('Buy an AI credit plan before using Create with AI.');
      return;
    }
    try {
      const { notice } = await assertAiCreditsForAttempt(designer.id);
      if (notice.level === 'exhausted') {
        setError(notice.message);
        return;
      }
      if (notice.level === 'low' && notice.message) {
        setError(notice.message);
        if (!window.confirm(`${notice.message}\n\nContinue with Create with AI?`)) {
          return;
        }
      }
    } catch {
      setError('Could not check your AI credits. Please try again.');
      return;
    }
    navigate(`/ai-quotation/${projectId}`);
  };

  if (designerLoading || loading || quoteLoading || (!offline && customerLoading)) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><div className="text-center"><div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-primary-100 border-t-primary-600" /><p className="text-gray-600">Loading quotation workspace…</p></div></div>;
  if (!user || !isDesigner || (!offline && !customer)) return <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6"><div className="max-w-md text-center"><AlertCircle className="mx-auto mb-4 h-12 w-12 text-red-500" /><h2 className="mb-2 text-2xl font-bold text-secondary-800">Unable to open project</h2><p className="mb-6 text-gray-600">{error || 'The project was not found or you do not have access.'}</p><button type="button" onClick={() => navigate('/designer-quotes')} className="rounded-xl bg-primary-600 px-5 py-3 font-semibold text-white">Back to Quotes</button></div></div>;

  return <div className="min-h-screen bg-slate-50 pb-24 lg:pb-10"><header className="border-b border-gray-200 bg-white"><div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8"><button type="button" onClick={() => navigate('/designer-quotes')} className="mb-3 inline-flex items-center gap-2 text-sm font-medium text-primary-700 hover:text-primary-800"><ArrowLeft className="h-4 w-4" /> Back to Quotes</button><div className="flex flex-col justify-between gap-4 md:flex-row md:items-end"><div><h1 className="text-2xl font-bold tracking-tight text-secondary-800 sm:text-3xl">{offline ? (editingExistingDraft ? 'Edit Offline Quotation' : 'Offline Quotation') : (editingExistingDraft ? 'Edit Quote' : 'Create Quote')}</h1><p className="mt-1 text-sm text-gray-500">{offline ? 'For a walk-in customer. This quotation is not linked to a project.' : `${customer!.project_name} · ${customer!.name}`}</p></div><div className="flex flex-wrap gap-2">{!offline && <button type="button" onClick={() => { void openAiQuote(); }} className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100"><Sparkles className="h-4 w-4" /> Create with AI</button>}{isProfessional && <button type="button" onClick={() => setShowTemplate(true)} className="inline-flex items-center gap-2 rounded-xl border border-primary-200 bg-primary-50 px-3 py-2 text-sm font-semibold text-primary-700 hover:bg-primary-100"><Sparkles className="h-4 w-4" /> Start with template</button>}<button type="button" onClick={deleteItemsWithoutValue} className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-100"><X className="h-4 w-4" /> Remove items without value</button><button type="button" onClick={addRoom} className="inline-flex items-center gap-2 rounded-xl bg-primary-600 px-3 py-2 text-sm font-semibold text-white hover:bg-primary-700"><Plus className="h-4 w-4" /> Add Room</button></div></div></div></header>
    <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8"><div className="mb-5">{error && <div className="mb-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />{error}<button type="button" className="ml-auto" onClick={() => setError(null)}><X className="h-4 w-4" /></button></div>}{success && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"><CheckCircle className="h-4 w-4" />{success}</div>}</div>{offline && <div className="mb-5 grid gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm md:grid-cols-4"><label className="text-sm font-medium text-gray-700">Customer name<input value={walkIn.name} onChange={event => setWalkIn(previous => ({ ...previous, name: event.target.value }))} placeholder="Walk-in customer" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-normal outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100" /></label><label className="text-sm font-medium text-gray-700">Phone <span className="text-xs font-normal text-gray-500">(10 digits)</span><input value={walkIn.phone} onChange={event => setWalkIn(previous => ({ ...previous, phone: event.target.value.replace(/\D/g, '').slice(0, 10) }))} inputMode="numeric" maxLength={10} placeholder="10 digit phone" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-normal outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100" /><span className={`mt-1 block text-xs ${walkIn.phone.length === 10 ? 'text-green-600' : 'text-gray-400'}`}>{walkIn.phone.length}/10</span></label><label className="text-sm font-medium text-gray-700">Email <span className="text-xs font-normal text-gray-500">(optional)</span><input type="email" value={walkIn.email} onChange={event => setWalkIn(previous => ({ ...previous, email: event.target.value }))} placeholder="Optional" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-normal outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100" /></label><label className="text-sm font-medium text-gray-700">Studio / address<input value={walkIn.address} onChange={event => setWalkIn(previous => ({ ...previous, address: event.target.value }))} placeholder="Optional" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-normal outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100" /></label></div>}<div className="mb-5 grid gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm md:grid-cols-4"><label className="text-sm font-medium text-gray-700 md:col-span-2">Quote title<input value={quoteData.title} onChange={event => setQuoteData(previous => ({ ...previous, title: event.target.value }))} placeholder="e.g. Complete 3BHK Interior Design" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-normal outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100" /></label><label className="text-sm font-medium text-gray-700">Valid until<input type="date" value={quoteData.valid_until} onChange={event => setQuoteData(previous => ({ ...previous, valid_until: event.target.value }))} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-normal outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100" /></label><label className="text-sm font-medium text-gray-700">Tax rate %<input type="number" min="0" max="100" step="0.01" value={quoteData.tax_rate} onChange={event => setQuoteData(previous => ({ ...previous, tax_rate: parseFloat(event.target.value) || 0 }))} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-normal outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100" /></label></div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]"><div className="space-y-4"><div className="flex items-center justify-between"><div><h2 className="text-lg font-semibold text-secondary-800">Rooms & items</h2><p className="text-sm text-gray-500">Organize the quote room by room.</p></div><button type="button" onClick={() => openAdd('On-Site Work')} className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"><Plus className="h-4 w-4" /> Add Item</button></div>{roomGroups.map(group => <QuoteRoomSection key={group.name} name={group.name} items={group.items} subtotal={roomSubtotal(group.items)} expanded={expandedRooms[group.name] ?? true} formatCurrency={formatCurrency} onToggle={() => setExpandedRooms(previous => ({ ...previous, [group.name]: !(previous[group.name] ?? true) }))} onAddItem={() => openAdd(group.name)} onRename={() => renameRoom(group.name)} onEditItem={openEdit} onDuplicateItem={duplicateItem} onDeleteItem={deleteItem} />)}<div className="rounded-2xl border border-dashed border-gray-300 bg-white p-4 text-center"><button type="button" onClick={addRoom} className="inline-flex items-center gap-2 text-sm font-semibold text-primary-700 hover:text-primary-800"><Plus className="h-4 w-4" /> Add another room</button></div><div className="flex flex-wrap gap-2 rounded-2xl border border-gray-200 bg-white p-4"><button type="button" onClick={() => setShowVoice(previous => !previous)} className="rounded-xl border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">{showVoice ? 'Hide voice input' : 'Add material by voice'}</button><button type="button" onClick={() => setShowModularVoice(previous => !previous)} className="rounded-xl border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">{showModularVoice ? 'Hide modular input' : 'Add modular item'}</button></div>{showVoice && <VoiceItemInput materials={materials} onAddItem={handleVoice} onClose={() => setShowVoice(false)} />}{showModularVoice && <ModularVoiceInput onAddItem={handleModularVoice} onClose={() => setShowModularVoice(false)} presetRates={[1600, 1800, 2000, 2200]} currentRate={0} onRateChange={() => undefined} />}<div className="grid gap-4 rounded-2xl border border-gray-200 bg-white p-4"><label className="text-sm font-medium text-gray-700">Quote description<textarea value={quoteData.description} onChange={event => setQuoteData(previous => ({ ...previous, description: event.target.value }))} rows={2} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-normal" placeholder="Describe the scope of work" /></label><label className="text-sm font-medium text-gray-700">Terms and conditions<textarea value={quoteData.terms_and_conditions} onChange={event => setQuoteData(previous => ({ ...previous, terms_and_conditions: event.target.value }))} rows={3} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-normal" /></label><label className="text-sm font-medium text-gray-700">Notes<textarea value={quoteData.notes} onChange={event => setQuoteData(previous => ({ ...previous, notes: event.target.value }))} rows={2} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-normal" /></label></div></div><div className="hidden lg:block"><div className="sticky top-6"><QuoteSummaryPanel offline={offline} subtotal={quoteData.subtotal} discount={quoteData.discount_amount} taxRate={quoteData.tax_rate} taxAmount={quoteData.tax_amount} total={quoteData.total_amount} saving={saving} savingAction={savingAction} formatCurrency={formatCurrency} onDiscountChange={value => setQuoteData(previous => ({ ...previous, discount_amount: value }))} onPreview={() => setShowPreview(true)} onSave={() => void handleSave('draft')} onSend={() => void handleSave('sent')} /></div></div></div></main>
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-primary-800 bg-primary-700 px-4 py-3 text-white shadow-lg lg:hidden"><div className="mx-auto flex max-w-2xl items-center justify-between gap-3"><div><p className="text-[11px] uppercase tracking-wide text-primary-100">Total quotation</p><p className="text-lg font-bold">{formatCurrency(quoteData.total_amount)}</p></div><button type="button" onClick={() => setShowSummary(true)} className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-primary-800">View Summary</button></div></div>
    {showSummary && <div className="fixed inset-0 z-50 flex items-end bg-black/40 lg:hidden"><button type="button" className="absolute inset-0" onClick={() => setShowSummary(false)} aria-label="Close summary" /><div className="relative w-full"><QuoteSummaryPanel mobile offline={offline} subtotal={quoteData.subtotal} discount={quoteData.discount_amount} taxRate={quoteData.tax_rate} taxAmount={quoteData.tax_amount} total={quoteData.total_amount} saving={saving} savingAction={savingAction} formatCurrency={formatCurrency} onDiscountChange={value => setQuoteData(previous => ({ ...previous, discount_amount: value }))} onPreview={() => { setShowSummary(false); setShowPreview(true); }} onSave={() => void handleSave('draft')} onSend={() => void handleSave('sent')} onClose={() => setShowSummary(false)} /></div></div>}
    <QuoteItemDrawer isOpen={drawer.open} item={drawer.index === null ? null : quoteData.items[drawer.index]} materials={materials} roomName={drawer.room} formatCurrency={formatCurrency} onClose={() => setDrawer(previous => ({ ...previous, open: false }))} onSave={item => { updateItem(drawer.index ?? quoteData.items.length, item); setDrawer(previous => ({ ...previous, open: false })); }} onUpload={handleUpload} />
    {showPreview && <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4"><div className="mx-auto my-6 max-w-3xl rounded-2xl bg-white shadow-2xl"><div className="sticky top-0 flex items-center justify-between border-b border-gray-200 bg-white px-5 py-4"><div><h2 className="text-xl font-bold text-secondary-800">Preview Quotation</h2><p className="text-sm text-gray-500">{quoteData.quote_number} · {offline ? 'Offline quotation' : customer!.project_name}</p></div><button type="button" onClick={() => setShowPreview(false)} className="rounded-lg p-2 hover:bg-gray-100" aria-label="Close preview"><X className="h-5 w-5" /></button></div><div className="space-y-4 p-5"><div><h3 className="text-2xl font-bold text-secondary-800">{quoteData.title || 'Untitled quotation'}</h3><p className="mt-1 text-sm text-gray-500">Prepared for {offline ? walkIn.name || 'Walk-in customer' : customer!.name}</p></div>{roomGroups.map(group => <div key={group.name} className="rounded-xl border border-gray-200"><div className="flex justify-between bg-gray-50 px-4 py-3 font-semibold text-secondary-800"><span>{group.name}</span><span>{formatCurrency(roomSubtotal(group.items))}</span></div><div className="divide-y divide-gray-100">{group.items.map(({ item }) => <div key={item.id ?? item.name} className="flex justify-between gap-4 px-4 py-3 text-sm"><span>{item.name}<span className="ml-2 text-xs text-gray-500">{item.pricing_mode === 'modular' ? `${item.area_sqft ?? item.quantity} sq ft` : `${item.quantity} ${item.unit}`}</span></span><strong>{formatCurrency(item.amount)}</strong></div>)}</div></div>)}<div className="ml-auto max-w-sm space-y-2 border-t border-gray-200 pt-4 text-sm"><div className="flex justify-between"><span>Subtotal</span><strong>{formatCurrency(quoteData.subtotal)}</strong></div><div className="flex justify-between"><span>Discount</span><strong>- {formatCurrency(quoteData.discount_amount)}</strong></div><div className="flex justify-between"><span>Tax ({quoteData.tax_rate}%)</span><strong>{formatCurrency(quoteData.tax_amount)}</strong></div><div className="flex justify-between border-t border-gray-200 pt-3 text-lg font-bold"><span>Total</span><span className="text-primary-700">{formatCurrency(quoteData.total_amount)}</span></div></div></div></div></div>}
    <QuoteTemplateSelector isOpen={showTemplate} onClose={() => setShowTemplate(false)} onApply={handleTemplate} />
  </div>;
};

export default DesignerQuoteGenerator;
