import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, Users, Calendar, Star, TrendingUp, Clock, CheckCircle, AlertCircle, Eye, MessageSquare, Award, Target, Activity, FileText, X, XCircle, BarChart as BarChartIcon, PieChart as PieChartIcon, LineChart as LineChartIcon, Filter, Search, CreditCard as Edit, Trash2, Send, ThumbsDown, Download, Mail, Phone, Edit3, ShieldCheck, Package, ShoppingBag } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useDesignerProfile } from '../hooks/useDesignerProfile';
import { supabase } from '../lib/supabase';
import { downloadFileFromStorage } from '../utils/downloadFile';
import QuoteMessagingPanel from '../components/QuoteMessagingPanel';
import QuoteMaterialEstimatePanel from '../components/QuoteMaterialEstimatePanel';
import BankTransferReview from '../components/payments/BankTransferReview';

interface Quote {
  id: string;
  designer_id: string;
  project_id: string | null;
  quote_type?: 'project' | 'offline';
  customer_name?: string | null;
  customer_email?: string | null;
  customer_phone?: string | null;
  customer_address?: string | null;
  quote_number: string;
  title: string;
  description: string;
  subtotal: number;
  discount_amount: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  status: 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired';
  valid_until: string;
  terms_and_conditions: string;
  notes: string;
  created_at: string;
  updated_at: string;
  customer_accepted?: boolean;
  acceptance_date?: string;
  design_image_url?: string | null;
  project: {
    project_name: string;
    name: string; // customer name
    email: string;
    phone: string;
    property_type: string;
  };
  items_count: { count: number };
  items?: {
    id: string;
    name: string;
    description: string;
    quantity: number;
    unit: string;
    unit_price: number;
    amount: number;
  }[];
}

const DesignerQuotes = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { designer, isDesigner, loading: designerLoading } = useDesignerProfile();
  
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedQuote, setSelectedQuote] = useState<Quote | null>(null);
  const [estimateQuote, setEstimateQuote] = useState<Quote | null>(null);
  const [showMessages, setShowMessages] = useState(false);
  const [changeRequests, setChangeRequests] = useState<Record<string, any[]>>({});
  const [unreadMessages, setUnreadMessages] = useState<Record<string, number>>({});
  const [bankProof, setBankProof] = useState<{ id: string; base_amount: number; upi_transaction_id: string | null; upi_screenshot_path: string | null } | null>(null);

  useEffect(() => {
    if (!designerLoading && designer) {
      fetchQuotes();
    }
  }, [designer, designerLoading]);

  useEffect(() => {
    if (!selectedQuote) {
      setBankProof(null);
      return;
    }
    supabase
      .from('payment_orders')
      .select('id, base_amount, upi_transaction_id, upi_screenshot_path')
      .eq('purpose', 'quote_advance')
      .eq('reference_id', selectedQuote.id)
      .eq('method', 'bank')
      .eq('status', 'awaiting_review')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => setBankProof(data));
  }, [selectedQuote]);

  // Realtime: refresh quotes when the designer_quotes table changes
  useEffect(() => {
    if (!designer) return;

    const channel = supabase
      .channel('designer-quotes-changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'designer_quotes',
          filter: `designer_id=eq.${designer.id}`,
        },
        () => {
          fetchQuotes();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [designer]);

  const fetchQuotes = async () => {
    if (!designer) return;

    try {
      setLoading(true);
      setError(null);

      const { data, error } = await supabase
        .from('designer_quotes')
        .select(`
          *,
          items_count:quote_items(count)
        `)
        .eq('designer_id', designer.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const projectIds = [...new Set((data || []).map((quote: { project_id?: string | null }) => quote.project_id).filter((id): id is string => Boolean(id)))];
      const projectsById: Record<string, Quote['project']> = {};
      if (projectIds.length > 0) {
        const { data: projects } = await supabase
          .from('designer_customer_projects')
          .select('id, project_name, name, email, phone, property_type')
          .in('id', projectIds);
        (projects || []).forEach((project) => {
          projectsById[project.id] = project;
        });
      }

      setQuotes((data || []).map((quote) => ({
        ...quote,
        project: quote.project_id ? projectsById[quote.project_id] || null : null,
      })));

      // Fetch change requests and unread message counts for these quotes
      const quoteIds = (data || []).map((q: any) => q.id);
      if (quoteIds.length > 0) {
        const { data: crData } = await supabase
          .from('quote_change_requests')
          .select('*')
          .in('quote_id', quoteIds)
          .order('created_at', { ascending: false });

        const crMap: Record<string, any[]> = {};
        (crData || []).forEach((cr: any) => {
          if (!crMap[cr.quote_id]) crMap[cr.quote_id] = [];
          crMap[cr.quote_id].push(cr);
        });
        setChangeRequests(crMap);

        const { data: msgData } = await supabase
          .from('quote_messages')
          .select('quote_id')
          .in('quote_id', quoteIds)
          .eq('sender_role', 'customer')
          .eq('read_by_designer', false);

        const msgMap: Record<string, number> = {};
        (msgData || []).forEach((m: any) => {
          msgMap[m.quote_id] = (msgMap[m.quote_id] || 0) + 1;
        });
        setUnreadMessages(msgMap);
      }
    } catch (error: any) {
      console.error('Error fetching quotes:', error);
      setError(error.message || 'Failed to load quotes');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteQuote = async (id: string) => {
    const quote = quotes.find((entry) => entry.id === id);
    if (quote?.customer_accepted || quote?.status === 'accepted') {
      setError('Accepted quotations cannot be deleted.');
      return;
    }

    if (!confirm('Are you sure you want to delete this quote? This action cannot be undone.')) {
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setSuccess(null);

      // Delete quote (cascade will delete items)
      const { error } = await supabase
        .from('designer_quotes')
        .delete()
        .eq('id', id)
        .eq('designer_id', designer?.id);

      if (error) throw error;

      setSuccess('Quote deleted successfully!');
      fetchQuotes();
    } catch (error: any) {
      console.error('Error deleting quote:', error);
      setError(error.message || 'Failed to delete quote');
    } finally {
      setLoading(false);
    }
  };

  const handleSendQuote = async (id: string) => {
    try {
      setLoading(true);
      setError(null); 
      setSuccess(null); 

      const { error } = await supabase
        .from('designer_quotes')
        .update({ status: 'sent' })
        .eq('id', id)
        .eq('designer_id', designer?.id);

      if (error) {
        console.error('Error sending quote:', error);
        throw error;
      }

      const sent = quotes.find((quote) => quote.id === id);
      setSuccess(sent?.quote_type === 'offline' ? 'Offline quotation marked as given to the customer.' : 'Quote sent to customer successfully!');
      fetchQuotes();
    } catch (error: any) {
      console.error('Error sending quote:', error);
      setError(error.message || 'Failed to send quote');
    } finally {
      setLoading(false);
    }
  };

  const filteredQuotes = quotes.filter(quote => {
    const matchesSearch = !searchTerm || 
                         quote.title.toLowerCase().includes(searchTerm.toLowerCase()) || 
                         quote.quote_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         (quote.project?.project_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                         (quote.project?.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                         (quote.customer_name || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = !statusFilter || quote.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2
    }).format(amount);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'draft':
        return <span className="inline-flex items-center rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 border border-sky-200">draft</span>;
      case 'sent':
        return <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 border border-blue-200">sent</span>;
      case 'changes_requested':
        return <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 border border-amber-200">
          <Edit3 className="w-3 h-3" />
          <span>Changes Requested</span>
        </span>;
      case 'accepted':
        return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">
          <CheckCircle className="w-3 h-3" />
          <span>accepted</span>
        </span>;
      case 'rejected':
        return <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 border border-red-200">
          <ThumbsDown className="w-3 h-3" />
          <span>rejected</span>
        </span>;
      case 'expired':
        return <span className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-700 border border-violet-200">expired</span>;
      default:
        return <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{status}</span>;
    }
  };

  const statusDotClass = (status: string) => {
    switch (status) {
      case 'draft':
        return 'bg-sky-500';
      case 'sent':
        return 'bg-blue-500';
      case 'accepted':
        return 'bg-emerald-500';
      case 'rejected':
        return 'bg-red-500';
      case 'expired':
        return 'bg-violet-500';
      default:
        return 'bg-slate-400';
    }
  };

  const quoteActionClass =
    'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100';

  if (designerLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-500 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user || !isDesigner) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-secondary-800 mb-4">Access Denied</h2>
          <p className="text-gray-600 mb-4">You need to be a registered designer to access this page.</p>
          <button
            onClick={() => navigate('/')}
            className="btn-primary"
          >
            Go to Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <h1 className="text-3xl font-bold text-secondary-900">Quotes</h1>
          <p className="mt-1 text-sm text-slate-500">
            Create, manage and track your quotations in one place.
          </p>
        </div>

        {/* Success/Error Messages */}
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-lg mb-6 flex items-start space-x-2">
            <AlertCircle className="w-5 h-5 mt-0.5 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="bg-green-50 border border-green-200 text-green-600 px-4 py-3 rounded-lg mb-6 flex items-start space-x-2">
            <CheckCircle className="w-5 h-5 mt-0.5 flex-shrink-0" />
            <span>{success}</span>
          </div>
        )}

        {/* Search + Status filter */}
        <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              placeholder="Search quotes, projects, clients..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-secondary-800 shadow-sm outline-none transition focus:border-primary-400 focus:ring-2 focus:ring-primary-100"
              aria-label="Search quotes"
            />
          </div>
          <div className="flex items-center gap-2 md:w-56">
            <Filter className="hidden h-4 w-4 text-slate-400 sm:block" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-secondary-800 shadow-sm outline-none transition focus:border-primary-400 focus:ring-2 focus:ring-primary-100"
              aria-label="Status"
            >
              <option value="">All</option>
              <option value="draft">Draft</option>
              <option value="sent">Sent</option>
              <option value="accepted">Accepted</option>
              <option value="rejected">Rejected</option>
              <option value="expired">Expired</option>
            </select>
          </div>
        </div>

        {/* Quotes List */}
        {loading && quotes.length === 0 ? (
          <div className="text-center py-12">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-500 mx-auto mb-4"></div>
            <p className="text-gray-600">Loading quotes...</p>
          </div>
        ) : filteredQuotes.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
            <FileText className="mx-auto mb-4 h-14 w-14 text-slate-300" />
            <h2 className="text-2xl font-bold text-secondary-800 mb-4">No Quotes Found</h2>
            <p className="text-gray-600 mb-8 max-w-md mx-auto">
              {quotes.length === 0
                ? "You haven't created any quotes yet."
                : 'No quotes match your current search filters.'}
            </p>
            {quotes.length === 0 && (
              <button
                type="button"
                onClick={() => navigate('/customer-projects')}
                className="btn-primary"
              >
                Create Your First Quote
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {filteredQuotes.map((quote) => (
              <article
                key={quote.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md"
              >
                <div className="flex flex-1 flex-col p-5">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusDotClass(quote.status)}`} />
                      <p className="truncate text-sm font-bold text-secondary-900">{quote.quote_number}</p>
                    </div>
                    {getStatusBadge(quote.status)}
                  </div>

                  {quote.quote_type === 'offline' ? (
                    <span className="mb-3 inline-flex w-fit items-center gap-1.5 rounded-full border border-primary-200 bg-primary-50 px-2.5 py-1 text-[11px] font-semibold text-primary-700">
                      <ShoppingBag className="h-3.5 w-3.5" />
                      Walk-in Offline
                    </span>
                  ) : (
                    <span className="mb-3 inline-flex w-fit items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                      Project
                    </span>
                  )}

                  <h3 className="text-lg font-bold text-secondary-900 line-clamp-2">{quote.title}</h3>
                  <p className="mt-1 text-sm text-slate-500 line-clamp-2">
                    {quote.description || 'No description provided'}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-secondary-800">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      Total {formatCurrency(quote.total_amount)}
                      {quote.customer_accepted && <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-slate-400" />
                      {quote.items_count ? quote.items_count.count : 0} items
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      Valid until {new Date(quote.valid_until).toLocaleDateString()}
                    </span>
                  </div>

                  <p className="mt-2 text-sm text-slate-500">
                    {quote.quote_type === 'offline'
                      ? `Walk-in: ${quote.customer_name || 'Customer'}`
                      : `Project: ${quote.project?.project_name || ''}`}
                  </p>

                  {quote.customer_accepted && (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                      <CheckCircle className="h-4 w-4 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-emerald-700">{formatCurrency(quote.total_amount)}</p>
                        <p className="text-xs">{quote.acceptance_date ? new Date(quote.acceptance_date).toLocaleDateString() : ''}</p>
                      </div>
                      <span className="rounded-full bg-emerald-200 px-2 py-0.5 text-xs font-medium text-emerald-800">
                        Confirmed
                      </span>
                    </div>
                  )}

                  {changeRequests[quote.id] && changeRequests[quote.id].some((cr: any) => cr.status === 'pending') && (
                    <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <p className="font-semibold">Change request pending</p>
                          <p className="text-xs text-red-700">
                            {changeRequests[quote.id].find((cr: any) => cr.status === 'pending')?.change_options?.join(', ') || 'Client has requested updates. Review and respond.'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {unreadMessages[quote.id] > 0 && (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-700">
                      <MessageSquare className="h-4 w-4 shrink-0" />
                      <span>
                        {unreadMessages[quote.id]} unread message{unreadMessages[quote.id] > 1 ? 's' : ''} from customer
                      </span>
                    </div>
                  )}

                  {quote.status === 'sent' && (
                    <div className="mt-3 flex items-center gap-1.5 text-xs text-blue-600">
                      <Send className="h-3 w-3" />
                      <span>Quote sent to customer</span>
                    </div>
                  )}
                </div>

                <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-slate-100 bg-slate-50/80 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const { data: itemsData } = await supabase
                        .from('quote_items')
                        .select('*')
                        .eq('quote_id', quote.id)
                        .order('created_at', { ascending: true });
                      setSelectedQuote({ ...quote, items: itemsData || [] });
                    }}
                    className={quoteActionClass}
                    title={quote.customer_accepted ? 'View confirmed' : 'View'}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>{quote.customer_accepted ? 'View confirmed' : 'View'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEstimateQuote(quote)}
                    className={quoteActionClass}
                    title="Estimate materials"
                  >
                    <Package className="h-3.5 w-3.5" />
                    <span>Materials</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedQuote(quote);
                      setShowMessages(true);
                    }}
                    className={`relative ${quoteActionClass}`}
                    title="Messages"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Messages</span>
                    {unreadMessages[quote.id] > 0 && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white">
                        {unreadMessages[quote.id]}
                      </span>
                    )}
                  </button>

                  {quote.status === 'draft' && (
                    <>
                      {(quote.project_id || quote.quote_type === 'offline') && (
                        <button
                          type="button"
                          onClick={() => navigate(
                            quote.project_id
                              ? `/generate-quote/${quote.project_id}?edit=${quote.id}`
                              : `/create-offline-quote?edit=${quote.id}`
                          )}
                          className={quoteActionClass}
                          title="Edit"
                        >
                          <Edit className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSendQuote(quote.id)}
                        className={quoteActionClass}
                        title="Send to Customer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send</span>
                      </button>
                    </>
                  )}

                  {!quote.customer_accepted && quote.status !== 'accepted' && (
                    <button
                      type="button"
                      onClick={() => handleDeleteQuote(quote.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50"
                      title="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      {selectedQuote && (
  <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
    <div className="bg-white rounded-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
      <div className="sticky top-0 bg-white border-b border-gray-200 p-6 flex items-center justify-between">
        <h2 className="text-2xl font-bold text-secondary-800">Quote Details</h2>
        <button
          onClick={() => setSelectedQuote(null)}
          className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
        >
          <XCircle className="w-6 h-6" />
        </button>
      </div>

      <div className="p-6">
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xl font-semibold text-secondary-800">{selectedQuote.title}</h3>
            <span className="text-2xl font-bold text-primary-600">
              ₹{selectedQuote.total_amount.toLocaleString('en-IN')}
            </span>
          </div>
          <p className="text-gray-600">{selectedQuote.description}</p>
          <div className="flex items-center space-x-4 mt-2 text-sm text-gray-500">
            <div className="flex items-center space-x-1">
              <Calendar className="w-4 h-4" />
              <span>Created: {new Date(selectedQuote.created_at).toLocaleDateString()}</span>
            </div>
            <div className="flex items-center space-x-1">
              <Clock className="w-4 h-4" />
              <span>Valid until: {new Date(selectedQuote.valid_until).toLocaleDateString()}</span>
            </div>
          </div>
        </div>

        {/* Change Request Details */}
        {changeRequests[selectedQuote.id] && changeRequests[selectedQuote.id].filter((cr: any) => cr.status === 'pending').length > 0 && (
          <div className="mb-6 bg-amber-50 border border-amber-200 rounded-xl p-5">
            <h4 className="font-semibold text-amber-800 mb-3 flex items-center space-x-2">
              <Edit3 className="w-5 h-5" />
              <span>Customer Change Request</span>
            </h4>
            {changeRequests[selectedQuote.id].filter((cr: any) => cr.status === 'pending').map((cr: any) => (
              <div key={cr.id} className="space-y-3">
                <div>
                  <p className="text-xs font-medium text-gray-600 mb-1">Requested Changes:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {cr.change_options?.map((opt: string) => (
                      <span key={opt} className="bg-amber-100 text-amber-800 px-2 py-1 rounded-md text-xs">
                        {opt.replace(/_/g, ' ')}
                      </span>
                    ))}
                  </div>
                </div>
                {cr.target_budget && (
                  <p className="text-sm text-gray-700"><span className="font-medium">Target Budget:</span> ₹{cr.target_budget.toLocaleString('en-IN')}</p>
                )}
                {cr.additional_instructions && (
                  <div>
                    <p className="text-xs font-medium text-gray-600 mb-1">Instructions:</p>
                    <p className="text-sm text-gray-700 bg-white rounded-lg p-3 border border-amber-100">{cr.additional_instructions}</p>
                  </div>
                )}
                <p className="text-xs text-gray-500">Revision round {cr.revision_round} of 3</p>
                <button
                  onClick={() => navigate(`/generate-quote/${selectedQuote.project_id}?revise=${selectedQuote.id}`)}
                  className="w-full bg-amber-500 hover:bg-amber-600 text-white py-2.5 rounded-lg font-medium transition-colors flex items-center justify-center space-x-2"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Submit Revised Quotation</span>
                </button>
              </div>
            ))}
          </div>
        )}

        {bankProof && (
          <BankTransferReview
            paymentOrderId={bankProof.id}
            amount={Number(bankProof.base_amount)}
            utr={bankProof.upi_transaction_id}
            screenshotPath={bankProof.upi_screenshot_path}
            onDecided={(action) => {
              setBankProof(null);
              setSuccess(action === 'approve' ? 'Bank transfer confirmed.' : 'Bank transfer rejected. The customer can submit it again.');
            }}
          />
        )}

        {selectedQuote.quote_type === 'offline' && (selectedQuote.customer_email || selectedQuote.customer_phone) && (
          <div className="mb-6 bg-green-50 border border-green-200 rounded-xl p-5">
            <h4 className="font-semibold text-green-800 mb-3">Walk-in customer</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {selectedQuote.customer_email && <p className="text-sm text-green-800">{selectedQuote.customer_email}</p>}
              {selectedQuote.customer_phone && <p className="text-sm text-green-800">{selectedQuote.customer_phone}</p>}
            </div>
          </div>
        )}

        {selectedQuote.project_id && selectedQuote.project && (selectedQuote.project.email || selectedQuote.project.phone) && (
          <div className="mb-6 bg-green-50 border border-green-200 rounded-xl p-5">
            <h4 className="font-semibold text-green-800 mb-3 flex items-center space-x-2">
              <CheckCircle className="w-5 h-5" />
              <span>Customer Contact Details</span>
            </h4>
            <p className="text-sm text-green-700 mb-3">The customer confirmed this quotation with the 10% payment.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {selectedQuote.project.email && (
                <div className="flex items-center space-x-3 bg-white rounded-lg p-3 border border-green-100">
                  <Mail className="w-5 h-5 text-green-600" />
                  <div>
                    <p className="text-xs text-gray-500">Email</p>
                    <a href={`mailto:${selectedQuote.project.email}`} className="text-sm font-medium text-green-700 hover:underline">
                      {selectedQuote.project.email}
                    </a>
                  </div>
                </div>
              )}
              {selectedQuote.project.phone && (
                <div className="flex items-center space-x-3 bg-white rounded-lg p-3 border border-green-100">
                  <Phone className="w-5 h-5 text-green-600" />
                  <div>
                    <p className="text-xs text-gray-500">Phone</p>
                    <a href={`tel:${selectedQuote.project.phone}`} className="text-sm font-medium text-green-700 hover:underline">
                      {selectedQuote.project.phone}
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {selectedQuote.project_id && selectedQuote.project && !selectedQuote.project.email && !selectedQuote.project.phone && (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">
            Only the customer name and property details are available. Phone and email are shared after the customer confirms this quotation with the 10% payment.
          </div>
        )}

        {selectedQuote.design_image_url && (
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <h4 className="font-semibold text-secondary-800">2D Design</h4>
              <button
                onClick={() => downloadFileFromStorage(selectedQuote.design_image_url!, `2d-design-${selectedQuote.quote_number}.png`)}
                className="flex items-center space-x-2 bg-primary-500 hover:bg-primary-600 text-white px-3 py-1.5 rounded-lg font-medium transition-colors text-sm"
              >
                <Download className="w-4 h-4" />
                <span>Download Design</span>
              </button>
            </div>
            <p className="text-xs text-gray-500 mt-2">
              This design was created using the 2D design tool. Use the download button to save it.
            </p>
          </div>
        )}

        {/* Items Table */}
        <div className="mb-6">
          <h4 className="font-semibold text-secondary-800 mb-3">Quote Items</h4>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Item</th>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Description</th>
                  <th className="text-right py-3 px-4 text-sm font-semibold text-gray-700">Units</th>
                  <th className="text-right py-3 px-4 text-sm font-semibold text-gray-700">Qty / Sq Ft</th>
                  <th className="text-right py-3 px-4 text-sm font-semibold text-gray-700">Unit Price</th>
                  <th className="text-right py-3 px-4 text-sm font-semibold text-gray-700">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {selectedQuote.items?.length > 0 ? selectedQuote.items.map((item: any) => {
                  const isModular = item.pricing_mode === 'modular';
                  const measure = isModular
                    ? `${Number(item.area_sqft ?? item.quantity ?? 0)} sq ft`
                    : `${item.quantity} ${item.unit || ''}`.trim();
                  const unitPrice = isModular
                    ? Number(item.per_sqft_rate ?? item.unit_price ?? 0)
                    : Number(item.unit_price ?? 0);
                  return (
                  <tr key={item.id} className="hover:bg-gray-50">
                    <td className="py-3 px-4 text-sm font-medium text-gray-800">{item.name}</td>
                    <td className="py-3 px-4 text-sm text-gray-600">{item.description}</td>
                    <td className="py-3 px-4 text-sm text-gray-600 text-right">{item.number_of_units || 1}</td>
                    <td className="py-3 px-4 text-sm text-gray-600 text-right">{measure}</td>
                    <td className="py-3 px-4 text-sm text-gray-600 text-right">₹{unitPrice.toLocaleString('en-IN')}</td>
                    <td className="py-3 px-4 text-sm font-medium text-gray-800 text-right">₹{Number(item.amount || 0).toLocaleString('en-IN')}</td>
                  </tr>
                  );
                }) : (
                  <tr>
                    <td colSpan={6} className="py-3 px-4 text-sm text-gray-500 text-center">No items available</td>
                  </tr>
                )}
              </tbody>
              <tfoot className="bg-gray-50">
                <tr>
                  <td colSpan={5} className="py-3 px-4 text-sm font-semibold text-gray-700 text-right">Subtotal</td>
                  <td className="py-3 px-4 text-sm font-semibold text-gray-700 text-right">₹{selectedQuote.subtotal.toLocaleString('en-IN')}</td>
                </tr>
                {selectedQuote.discount_amount > 0 && (
                  <tr>
                    <td colSpan={5} className="py-3 px-4 text-sm font-semibold text-gray-700 text-right">Discount</td>
                    <td className="py-3 px-4 text-sm font-semibold text-green-600 text-right">-₹{selectedQuote.discount_amount.toLocaleString('en-IN')}</td>
                  </tr>
                )}
                <tr>
                  <td colSpan={5} className="py-3 px-4 text-sm font-semibold text-gray-700 text-right">
                    Tax ({selectedQuote.tax_rate}%)
                  </td>
                  <td className="py-3 px-4 text-sm font-semibold text-gray-700 text-right">₹{selectedQuote.tax_amount.toLocaleString('en-IN')}</td>
                </tr>
                <tr>
                  <td colSpan={5} className="py-3 px-4 text-base font-bold text-secondary-800 text-right">Total</td>
                  <td className="py-3 px-4 text-base font-bold text-primary-600 text-right">₹{selectedQuote.total_amount.toLocaleString('en-IN')}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {selectedQuote.terms_and_conditions && (
          <div className="mb-6">
            <h4 className="font-semibold text-secondary-800 mb-3">Terms & Conditions</h4>
            <div className="bg-gray-50 p-4 rounded-lg text-sm text-gray-600">
              {selectedQuote.terms_and_conditions}
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            onClick={() => setEstimateQuote(selectedQuote)}
            className="inline-flex h-9 items-center rounded-md bg-[#D96C4D] px-3 text-sm font-semibold text-white hover:bg-[#c55d40]"
          >
            Estimate materials
          </button>
          <button
            onClick={() => setSelectedQuote(null)}
            className="inline-flex h-9 items-center rounded-md border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  </div>
)}

      {/* Designer Messaging Panel */}
      {showMessages && selectedQuote && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full max-h-[90vh] overflow-hidden">
            <QuoteMessagingPanel quoteId={selectedQuote.id} role="designer" onClose={() => { setShowMessages(false); setSelectedQuote(null); fetchQuotes(); }} />
          </div>
        </div>
      )}

      {estimateQuote && designer && (
        <QuoteMaterialEstimatePanel
          quoteId={estimateQuote.id}
          quoteNumber={estimateQuote.quote_number}
          quoteTitle={estimateQuote.title}
          designerId={designer.id}
          onClose={() => setEstimateQuote(null)}
        />
      )}

    </div>
  );
};

export default DesignerQuotes;