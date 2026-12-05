import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, MapPin, IndianRupee as Rupee, Clock, User, Mail, Phone, MessageSquare, Loader2, AlertCircle, RefreshCw, FileText, Upload, Eye, BarChart3, Users, Star, TrendingUp, CheckCircle, Award, Target, Activity, X, XCircle, BarChart as BarChartIcon, PieChart as PieChartIcon, LineChart as LineChartIcon, Filter, Search, CreditCard as Edit, Trash2, Send, Plus, Image as ImageIcon, Share2, LayoutGrid } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useDesignerProfile } from '../hooks/useDesignerProfile';
import { supabase } from '../lib/supabase';
import ProjectImageUploader from '../components/ProjectImageUploader';

interface ProjectShare {
  id: string;
  project_id: string;
  customer_id: string;
  designer_email: string;
  designer_phone: string | null;
  message: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  project: {
    id: string;
    name: string;
    email: string;
    phone: string;
    location: string;
    project_name: string;
    property_type: string;
    project_area: string | null;
    budget_range: string;
    timeline: string;
    requirements: string;
    preferred_designer: string | null;
    layout_image_url: string | null;
    inspiration_links: string[];
    room_types: string[];
    special_requirements: string | null;
    status: string;
    created_at: string;
  };
}

interface AssignedProject {
  id: string;
  user_id: string;
  name: string;
  email: string;
  phone: string;
  location: string;
  project_name: string;
  property_type: string;
  project_area: string | null;
  budget_range: string;
  timeline: string;
  requirements: string;
  preferred_designer: string | null;
  layout_image_url: string | null;
  inspiration_links: string[];
  room_types: string[];
  special_requirements: string | null;
  status: string;
  assignment_status: string;
  assigned_designer_id: string;
  created_at: string;
  updated_at: string;
}

const CustomerProjects = () => {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { designer, isDesigner, loading: designerLoading, error: designerError } = useDesignerProfile();
  const [projectShares, setProjectShares] = useState<ProjectShare[]>([]);
  const [assignedProjects, setAssignedProjects] = useState<AssignedProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [debugInfo, setDebugInfo] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'assigned' | 'shared'>('assigned');
  const [searchQuery, setSearchQuery] = useState('');
  const [acceptedQuotes, setAcceptedQuotes] = useState<any[]>([]);
  const [selectedQuote, setSelectedQuote] = useState<Quote | null>(null);
  const [showImageUploader, setShowImageUploader] = useState(false);
  const [selectedProjectForUpload, setSelectedProjectForUpload] = useState<AssignedProject | null>(null);

interface Quote {
  id: string;
  designer_id: string;
  project_id: string;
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
  acceptance_date?: string;
  customer_accepted?: boolean;
  customer_feedback?: string | null;
  items?: any[];
}

  // Debug logging for hook states
  useEffect(() => {
    console.log('CustomerProjects - Hook states:', {
      authLoading,
      designerLoading,
      user: user ? { id: user.id, email: user.email } : null,
      designer: designer ? { id: designer.id, email: designer.email, isActive: designer.is_active } : null,
      isDesigner,
      designerError
    });
  }, [authLoading, designerLoading, user, designer, isDesigner, designerError]);

  useEffect(() => {
    // Wait for both auth and designer loading to complete
    if (authLoading || designerLoading) {
      console.log('Still loading...', { authLoading, designerLoading });
      return;
    }
    
    if (!user) {
      console.log('No user, redirecting to home');
      navigate('/');
      return;
    }
    
    if (designerError) {
      console.log('Designer error:', designerError);
      setError(`Designer profile error: ${designerError}`);
      setLoading(false);
      return;
    }
    
    if (!isDesigner || !designer) {
      console.log('User is not a designer or designer data missing', { isDesigner, designer: !!designer });
      setError('You need to be a registered designer to view customer projects.');
      setLoading(false);
      return;
    }
    
    console.log('All checks passed, fetching projects');
    fetchProjects();
  }, [user, designer, isDesigner, authLoading, designerLoading, designerError, navigate]);

  // Realtime: refresh projects when quotes change (e.g. customer accepts/rejects)
  useEffect(() => {
    if (!designer) return;

    const channel = supabase
      .channel('designer-customer-projects-quotes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'designer_quotes',
          filter: `designer_id=eq.${designer.id}`,
        },
        () => {
          fetchProjects();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [designer]);

  const fetchProjects = async () => {
    if (!user || !designer) {
      console.log('Cannot fetch - missing user or designer');
      return;
    }
    
    try {
      setLoading(true);
      setError(null);
      setDebugInfo(null);
      
      console.log('Fetching projects for designer:', {
        designerId: designer.id,
        designerEmail: designer.email,
        userId: user.id,
        isActive: designer.is_active
      });

      // Fetch assigned projects (projects where assigned_designer_id is set and status is NOT 'shared')
      // This includes: assigned, pending, finalized, in_progress, completed
      console.log('Fetching assigned projects...');
      const { data: assignedData, error: assignedError } = await supabase
        .from('designer_customer_projects')
        .select('*')
        .eq('assigned_designer_id', designer.id)
        .neq('assignment_status', 'shared')
        .order('created_at', { ascending: false });

      if (assignedError) {
        console.error('Error fetching assigned projects:', assignedError);
        throw new Error(`Failed to fetch assigned projects: ${assignedError.message}`);
      }

      console.log('Assigned projects query result:', { assignedData });

      setAssignedProjects(assignedData || []);

      // Fetch quotes for assigned projects
      const assignedProjectIds = assignedData?.map(p => p.id) || [];
      let assignedQuotesData: any[] = [];
      if (assignedProjectIds.length > 0) {
        const { data: quotesData, error: quotesError } = await supabase
          .from('designer_quotes')
          .select(`
            *,
            items:quote_items(*)
          `)
          .eq('designer_id', designer.id)
          .in('project_id', assignedProjectIds)
          .order('created_at', { ascending: false });

        if (quotesError) {
          console.error('Error fetching assigned project quotes:', quotesError);
        } else {
          assignedQuotesData = quotesData || [];
        }
      }

      // Shared projects are either assigned to this designer or sent through project_shares.
      console.log('Fetching shared projects...');
      const [{ data: assignedShared, error: sharedError }, { data: shareRows, error: shareListError }] = await Promise.all([
        supabase
          .from('designer_customer_projects')
          .select('*')
          .eq('assigned_designer_id', designer.id)
          .eq('assignment_status', 'shared')
          .order('created_at', { ascending: false }),
        supabase
          .from('project_shares')
          .select('project_id')
          .eq('designer_email', designer.email),
      ]);
      const sharedIds = new Set((assignedShared || []).map((project) => project.id));
      const extraIds = [...new Set((shareRows || []).map((row) => row.project_id).filter((id): id is string => Boolean(id) && !sharedIds.has(id)))];
      let extraShared: typeof assignedShared = [];
      if (extraIds.length > 0) {
        const { data: extraRows, error: extraError } = await supabase
          .from('designer_customer_projects')
          .select('*')
          .in('id', extraIds)
          .eq('assignment_status', 'shared');
        if (extraError) console.error('Error fetching shared project rows:', extraError);
        else extraShared = extraRows || [];
      }
      const sharedData = [...(assignedShared || []), ...(extraShared || [])];
      if (shareListError) console.error('Error fetching project shares:', shareListError);

      console.log('Shared projects query result:', { sharedData, sharedError });

      if (sharedError) {
        console.error('Error fetching shared projects:', sharedError);
        console.warn('Could not fetch shared projects, continuing with assigned projects only');
        setProjectShares([]);
      } else {
        // Transform shared projects to match ProjectShare interface
        const transformedShared = sharedData?.map(project => ({
          id: project.id,
          project_id: project.id,
          customer_id: project.user_id,
          designer_email: designer.email,
          designer_phone: null,
          message: null,
          status: 'shared',
          created_at: project.created_at,
          updated_at: project.updated_at,
          project: project
        })) || [];
        setProjectShares(transformedShared);
      }

      // Fetch quotes for shared projects
      const sharedProjectIds = sharedData?.map(s => s.id) || [];
      let sharedQuotesData: any[] = [];
      if (sharedProjectIds.length > 0) {
        const { data: quotesData, error: quotesError } = await supabase
          .from('designer_quotes')
          .select(`
            *,
            items:quote_items(*)
          `)
          .eq('designer_id', designer.id)
          .in('project_id', sharedProjectIds)
          .order('created_at', { ascending: false });

        if (quotesError) {
          console.error('Error fetching shared project quotes:', quotesError);
        } else {
  sharedQuotesData = quotesData || [];

  console.log('DEBUG sharedProjectIds:', sharedProjectIds);
  console.log('DEBUG sharedQuotesData:', sharedQuotesData);
}
      }

      // Set accepted quotes from both assigned and shared
      setAcceptedQuotes([...assignedQuotesData, ...sharedQuotesData]);

      setDebugInfo({
        designerInfo: {
          id: designer.id,
          email: designer.email,
          userId: user.id,
          isActive: designer.is_active
        },
        assignedCount: assignedData?.length || 0,
        sharedCount: sharedData?.length || 0,
        totalProjects: (assignedData?.length || 0) + (sharedData?.length || 0)
      });

    } catch (error: any) {
      console.error('Error fetching projects:', error);
      setError(error.message || 'Failed to load customer projects');
      
      setDebugInfo({
        error: error.message,
        designerInfo: {
          email: designer?.email,
          userId: user?.id,
          isActive: designer?.is_active
        }
      });
    } finally {
      setLoading(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status.toLowerCase()) {
      case 'shared':
        return 'bg-cyan-50 text-cyan-700 border border-cyan-200';
      case 'assigned':
        return 'bg-primary-50 text-primary-700 border border-primary-200';
      case 'in_progress':
        return 'bg-sky-50 text-sky-700 border border-sky-200';
      case 'finalized':
        return 'bg-violet-50 text-violet-700 border border-violet-200';
      case 'pending':
        return 'bg-amber-50 text-amber-700 border border-amber-200';
      case 'completed':
        return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
      case 'cancelled':
        return 'bg-red-50 text-red-700 border border-red-200';
      default:
        return 'bg-amber-50 text-amber-700 border border-amber-200';
    }
  };

  const cardActionClass =
    'flex min-w-[4.5rem] flex-col items-center gap-1 rounded-lg px-1 py-1 text-center transition-colors';
  const cardActionIconClass =
    'inline-flex h-9 w-9 items-center justify-center rounded-lg border text-current shadow-sm';
  const cardActionLabelClass = 'text-[10px] font-semibold leading-tight';
  const actionTone = {
    details: 'text-sky-700 hover:bg-sky-50',
    detailsIcon: 'border-sky-200 bg-sky-50 text-sky-700',
    updates: 'text-emerald-700 hover:bg-emerald-50',
    updatesIcon: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    bill: 'text-amber-700 hover:bg-amber-50',
    billIcon: 'border-amber-200 bg-amber-50 text-amber-700',
    quote: 'text-violet-700 hover:bg-violet-50',
    quoteIcon: 'border-violet-200 bg-violet-50 text-violet-700',
    gallery: 'text-indigo-700 hover:bg-indigo-50',
    galleryIcon: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    create: 'text-primary-700 hover:bg-primary-50',
    createIcon: 'border-primary-200 bg-primary-50 text-primary-700',
    contact: 'text-slate-700 hover:bg-slate-100',
    contactIcon: 'border-slate-200 bg-slate-50 text-slate-700',
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const matchesSearch = (...values: Array<string | null | undefined>) => {
    if (!normalizedSearch) return true;
    return values.some((value) => (value || '').toLowerCase().includes(normalizedSearch));
  };

  const filteredAssignedProjects = assignedProjects.filter((project) =>
    matchesSearch(
      project.project_name,
      project.name,
      project.location,
      project.email,
      project.phone,
      project.budget_range,
      project.timeline,
      project.requirements,
      project.property_type,
      project.assignment_status,
      project.status,
      ...(project.room_types || [])
    )
  );

  const filteredProjectShares = projectShares.filter((share) =>
    matchesSearch(
      share.project.project_name,
      share.project.name,
      share.project.location,
      share.project.email,
      share.project.phone,
      share.project.budget_range,
      share.project.timeline,
      share.project.requirements,
      share.project.property_type,
      share.project.status,
      share.message,
      ...(share.project.room_types || [])
    )
  );

  const getStatusText = (status: string) => {
    switch (status.toLowerCase()) {
      case 'shared':
        return 'Shared';
      case 'assigned':
        return 'Assigned';
      case 'pending':
        return 'Pending';
      case 'finalized':
        return 'Finalized';
      case 'in_progress':
        return 'In Progress';
      case 'completed':
        return 'Completed';
      case 'cancelled':
        return 'Cancelled';
      default:
        return 'Pending';
    }
  };

  
  // Show loading while auth or designer data is loading
  if (authLoading || designerLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-500 mx-auto mb-4"></div>
          <p className="text-gray-600">
            {authLoading ? 'Loading user...' : 'Loading designer profile...'}
          </p>
        </div>
      </div>
    );
  }

  // Show error if user is not authenticated
  if (!user) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-secondary-800 mb-4">Access Denied</h2>
          <p className="text-gray-600 mb-4">You need to be signed in to view customer projects.</p>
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

  // Show error if user is not a designer
  if (!isDesigner || !designer) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-secondary-800 mb-4">Access Denied</h2>
          <p className="text-gray-600 mb-4">
            You need to be a registered designer to view customer projects.
          </p>
          {designerError && (
            <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-lg mb-4 max-w-md mx-auto">
              <p className="text-sm">{designerError}</p>
            </div>
          )}
          <div className="flex space-x-4 justify-center">
            <button
              onClick={() => navigate('/register-designer')}
              className="btn-primary"
            >
              Register as Designer
            </button>
            <button
              onClick={() => navigate('/')}
              className="bg-gray-200 text-gray-800 px-6 py-2 rounded-lg font-medium hover:bg-gray-300 transition-colors"
            >
              Go to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-500 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading customer projects...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center max-w-4xl mx-auto px-4">
          <div className="bg-red-50 border border-red-200 text-red-600 px-6 py-4 rounded-lg mb-4">
            <div className="flex items-start space-x-3">
              <AlertCircle className="w-5 h-5 mt-0.5 flex-shrink-0" />
              <div className="text-left">
                <p className="font-medium">Error loading customer projects</p>
                <p className="text-sm mt-1">{error}</p>
              </div>
            </div>
          </div>
          
          {debugInfo && (
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 mb-4 text-left">
              <h3 className="font-medium text-gray-800 mb-2">Debug Information:</h3>
              <div className="text-xs text-gray-600 space-y-2">
                <div>
                  <strong>Designer Email:</strong> {debugInfo.designerInfo?.email}
                </div>
                <div>
                  <strong>User ID:</strong> {debugInfo.designerInfo?.userId}
                </div>
                <div>
                  <strong>Is Active:</strong> {debugInfo.designerInfo?.isActive ? 'Yes' : 'No'}
                </div>
                {debugInfo.error && (
                  <div>
                    <strong>Error Details:</strong> {debugInfo.error}
                  </div>
                )}
              </div>
            </div>
          )}
          
          <div className="flex space-x-4 justify-center">
            <button
              onClick={fetchProjects}
              className="btn-primary flex items-center space-x-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Try Again</span>
            </button>
            <button
              onClick={() => navigate('/')}
              className="bg-gray-200 text-gray-800 px-6 py-2 rounded-lg font-medium hover:bg-gray-300 transition-colors"
            >
              Go Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Tab Navigation — Assigned / Shared (existing labels) */}
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('assigned')}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                activeTab === 'assigned'
                  ? 'border-primary-500 bg-primary-500 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <User className="h-4 w-4" />
              <span>Assigned Projects ({assignedProjects.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('shared')}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                activeTab === 'shared'
                  ? 'border-primary-500 bg-primary-500 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Share2 className="h-4 w-4" />
              <span>Shared Projects ({projectShares.length})</span>
            </button>
          </div>

          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search projects, customers, location, phone…"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-secondary-800 shadow-sm outline-none transition focus:border-primary-400 focus:ring-2 focus:ring-primary-100"
              aria-label="Search customer projects"
            />
          </div>
        </div>

        {/* Content */}
        {activeTab === 'assigned' ? (
          // Assigned Projects
          assignedProjects.length === 0 ? (
            <div className="text-center py-12">
              <div className="bg-white rounded-xl shadow-lg p-12">
                <div className="w-24 h-24 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-6">
                  <User className="w-12 h-12 text-gray-400" />
                </div>
                <h2 className="text-2xl font-bold text-secondary-800 mb-4">No Assigned Projects Yet</h2>
                <p className="text-gray-600 mb-8 max-w-md mx-auto">
                  When customers assign projects to you, they will appear here. 
                  Make sure your profile is complete and visible to attract more clients.
                </p>
                <div className="flex flex-col sm:flex-row gap-4 justify-center">
                  <button
                    onClick={() => navigate('/edit-designer-profile')}
                    className="btn-primary"
                  >
                    Update My Profile
                  </button>
                  <button
                    onClick={fetchProjects}
                    className="bg-gray-200 text-gray-800 px-6 py-2 rounded-lg font-medium hover:bg-gray-300 transition-colors flex items-center justify-center space-x-2"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>
            </div>
          ) : filteredAssignedProjects.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
              <Search className="mx-auto mb-3 h-10 w-10 text-slate-300" />
              <h2 className="text-lg font-semibold text-secondary-800">No matching assigned projects</h2>
              <p className="mt-2 text-sm text-slate-500">
                Try a different search for project name, customer, location, or phone.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {filteredAssignedProjects.map((project) => {
              const acceptedQuote = acceptedQuotes.find(q => q.project_id === project.id);
              const projectQuotesForShare = acceptedQuotes.filter(q => q.project_id === project.id);
              const roomsLabel = project.room_types?.length
                ? project.room_types.join(' + ')
                : null;
              return (
                <article
                  key={project.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md"
                >
                  <div className="flex flex-1 flex-col p-5">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize ${getStatusColor(project.assignment_status || 'assigned')}`}>
                        {getStatusText(project.assignment_status || 'assigned')}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        Assigned {new Date(project.created_at).toLocaleDateString()}
                      </span>
                    </div>

                    <h3 className="text-lg font-bold text-secondary-900 line-clamp-2">
                      {project.project_name}
                    </h3>
                    <div className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-600">
                      <MapPin className="h-4 w-4 shrink-0 text-primary-600" />
                      <span className="truncate">{project.location}</span>
                    </div>
                    {project.requirements && (
                      <p className="mt-2 text-sm text-slate-500 line-clamp-2">{project.requirements}</p>
                    )}

                    <div className="mt-4 grid grid-cols-2 gap-3 border-y border-slate-100 py-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Budget</p>
                        <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-secondary-800">
                          <Rupee className="h-4 w-4 shrink-0 text-primary-600" />
                          <span className="truncate">{project.budget_range}</span>
                        </div>
                      </div>
                      <div className="min-w-0 border-l border-slate-100 pl-3">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Timeline</p>
                        <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-secondary-800">
                          <Calendar className="h-4 w-4 shrink-0 text-slate-500" />
                          <span className="truncate">{project.timeline}</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 space-y-1.5 text-sm text-slate-600">
                      <div className="flex items-center gap-2">
                        <User className="h-4 w-4 shrink-0 text-primary-600" />
                        <span className="font-medium text-secondary-800">{project.name}</span>
                      </div>
                      {project.email && (
                        <div className="flex items-center gap-2">
                          <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                          <a href={`mailto:${project.email}`} className="truncate text-primary-700 hover:text-primary-800">
                            {project.email}
                          </a>
                        </div>
                      )}
                      {project.phone && (
                        <div className="flex items-center gap-2">
                          <Phone className="h-4 w-4 shrink-0 text-slate-400" />
                          <a href={`tel:${project.phone}`} className="text-primary-700 hover:text-primary-800">
                            {project.phone}
                          </a>
                        </div>
                      )}
                      {!project.email && !project.phone && (
                        <p className="text-xs text-amber-700">
                          Phone and email are shared after the customer confirms a quotation with the 10% payment.
                        </p>
                      )}
                    </div>

                    {roomsLabel && (
                      <div className="mt-3 flex items-start gap-2 text-sm text-slate-600">
                        <LayoutGrid className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                        <span>{roomsLabel}</span>
                      </div>
                    )}

                    <div className="mt-3 space-y-1 text-xs text-slate-500">
                      <p><span className="font-medium text-slate-600">Property:</span> {project.property_type}</p>
                      {project.project_area && (
                        <p><span className="font-medium text-slate-600">Area:</span> {project.project_area}</p>
                      )}
                      {project.preferred_designer && (
                        <p><span className="font-medium text-slate-600">Preferred Designer:</span> {project.preferred_designer}</p>
                      )}
                    </div>

                    {acceptedQuote && (
                      <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
                        <p className="font-medium text-emerald-800 flex items-center gap-1">
                          Accepted Quote: ₹{acceptedQuote.total_amount.toLocaleString()}
                          <CheckCircle className="h-3.5 w-3.5" />
                        </p>
                        <p className="text-emerald-700">
                          Quote #{acceptedQuote.quote_number} · Accepted on{' '}
                          {new Date(acceptedQuote.acceptance_date).toLocaleDateString()}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="mt-auto flex flex-wrap items-start justify-start gap-1 border-t border-slate-100 bg-slate-50/70 px-3 py-3">
                    <button
                      type="button"
                      onClick={() => navigate(`/project-detail/${project.id}`)}
                      className={`${cardActionClass} ${actionTone.details}`}
                      title="View Details"
                    >
                      <span className={`${cardActionIconClass} ${actionTone.detailsIcon}`}>
                        <Eye className="h-4 w-4" />
                      </span>
                      <span className={cardActionLabelClass}>View Details</span>
                    </button>
                    {project.assignment_status === 'in_progress' && (
                      <button
                        type="button"
                        onClick={() => navigate(`/project-detail/${project.id}?tab=updates`)}
                        className={`${cardActionClass} ${actionTone.updates}`}
                        title="Add Updates"
                      >
                        <span className={`${cardActionIconClass} ${actionTone.updatesIcon}`}>
                          <Upload className="h-4 w-4" />
                        </span>
                        <span className={cardActionLabelClass}>Add Updates</span>
                      </button>
                    )}
                    {projectQuotesForShare.length > 0 && (
                      <button
                        type="button"
                        onClick={() => navigate(`/project-bill/${project.id}`)}
                        className={`${cardActionClass} ${actionTone.bill}`}
                        title="Manage Bill"
                      >
                        <span className={`${cardActionIconClass} ${actionTone.billIcon}`}>
                          <FileText className="h-4 w-4" />
                        </span>
                        <span className={cardActionLabelClass}>Bill</span>
                      </button>
                    )}
                    {acceptedQuote && (
                      <button
                        type="button"
                        onClick={() => setSelectedQuote(acceptedQuote)}
                        className={`${cardActionClass} ${actionTone.quote}`}
                        title="View Quote"
                      >
                        <span className={`${cardActionIconClass} ${actionTone.quoteIcon}`}>
                          <Eye className="h-4 w-4" />
                        </span>
                        <span className={cardActionLabelClass}>View Quote</span>
                      </button>
                    )}
                    {project.assignment_status === 'completed' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProjectForUpload(project);
                          setShowImageUploader(true);
                        }}
                        className={`${cardActionClass} ${actionTone.gallery}`}
                        title="Upload Gallery Images"
                      >
                        <span className={`${cardActionIconClass} ${actionTone.galleryIcon}`}>
                          <ImageIcon className="h-4 w-4" />
                        </span>
                        <span className={cardActionLabelClass}>Upload Gallery Images</span>
                      </button>
                    )}
                  </div>
                </article>
              )})}
            </div>
          )
        ) : (
          // Shared Projects (existing code)
          projectShares.length === 0 ? (
            <div className="text-center py-12">
              <div className="bg-white rounded-xl shadow-lg p-12">
                <div className="w-24 h-24 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-6">
                  <MessageSquare className="w-12 h-12 text-gray-400" />
                </div>
                <h2 className="text-2xl font-bold text-secondary-800 mb-4">No Shared Projects Yet</h2>
                <p className="text-gray-600 mb-8 max-w-md mx-auto">
                  When customers share their projects with you via email, they will appear here. 
                  Make sure your profile is complete and visible to attract more clients.
                </p>
                <div className="flex flex-col sm:flex-row gap-4 justify-center">
                  <button
                    onClick={() => navigate('/edit-designer-profile')}
                    className="btn-primary"
                  >
                    Update My Profile
                  </button>
                  <button
                    onClick={fetchProjects}
                    className="bg-gray-200 text-gray-800 px-6 py-2 rounded-lg font-medium hover:bg-gray-300 transition-colors flex items-center justify-center space-x-2"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>
            </div>
          ) : filteredProjectShares.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
              <Search className="mx-auto mb-3 h-10 w-10 text-slate-300" />
              <h2 className="text-lg font-semibold text-secondary-800">No matching shared projects</h2>
              <p className="mt-2 text-sm text-slate-500">
                Try a different search for project name, customer, location, or phone.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {filteredProjectShares.map((share) => {
                const projectQuotesForShare = acceptedQuotes.filter(q => q.project_id === share.project_id);
                const roomsLabel = share.project.room_types?.length
                  ? share.project.room_types.join(' + ')
                  : null;
                return (
                <article
                  key={share.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md"
                >
                  <div className="flex flex-1 flex-col p-5">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize ${getStatusColor(share.project.status)}`}>
                        {getStatusText(share.project.status)}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        Shared {new Date(share.created_at).toLocaleDateString()}
                      </span>
                    </div>

                    <h3 className="text-lg font-bold text-secondary-900 line-clamp-2">
                      {share.project.project_name}
                    </h3>
                    <div className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-600">
                      <MapPin className="h-4 w-4 shrink-0 text-primary-600" />
                      <span className="truncate">{share.project.location}</span>
                    </div>
                    {share.project.requirements && (
                      <p className="mt-2 text-sm text-slate-500 line-clamp-2">{share.project.requirements}</p>
                    )}

                    <div className="mt-4 grid grid-cols-2 gap-3 border-y border-slate-100 py-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Budget</p>
                        <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-secondary-800">
                          <Rupee className="h-4 w-4 shrink-0 text-primary-600" />
                          <span className="truncate">{share.project.budget_range}</span>
                        </div>
                      </div>
                      <div className="min-w-0 border-l border-slate-100 pl-3">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Timeline</p>
                        <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-secondary-800">
                          <Calendar className="h-4 w-4 shrink-0 text-slate-500" />
                          <span className="truncate">{share.project.timeline}</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 space-y-1.5 text-sm text-slate-600">
                      <div className="flex items-center gap-2">
                        <User className="h-4 w-4 shrink-0 text-primary-600" />
                        <span className="font-medium text-secondary-800">{share.project.name}</span>
                      </div>
                      {share.project.email && (
                        <div className="flex items-center gap-2">
                          <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                          <a href={`mailto:${share.project.email}`} className="truncate text-primary-700 hover:text-primary-800">
                            {share.project.email}
                          </a>
                        </div>
                      )}
                      {share.project.phone && (
                        <div className="flex items-center gap-2">
                          <Phone className="h-4 w-4 shrink-0 text-slate-400" />
                          <a href={`tel:${share.project.phone}`} className="text-primary-700 hover:text-primary-800">
                            {share.project.phone}
                          </a>
                        </div>
                      )}
                      {!share.project.email && !share.project.phone && (
                        <p className="text-xs text-amber-700">
                          Phone and email are shared after the customer confirms a quotation with the 10% payment.
                        </p>
                      )}
                    </div>

                    {share.message && (
                      <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <p className="text-sm font-medium text-slate-700 mb-1">Personal Message:</p>
                        <p className="text-sm text-slate-600">{share.message}</p>
                      </div>
                    )}

                    {roomsLabel && (
                      <div className="mt-3 flex items-start gap-2 text-sm text-slate-600">
                        <LayoutGrid className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                        <span>{roomsLabel}</span>
                      </div>
                    )}

                    <div className="mt-3 space-y-1 text-xs text-slate-500">
                      <p><span className="font-medium text-slate-600">Property:</span> {share.project.property_type}</p>
                      {share.project.project_area && (
                        <p><span className="font-medium text-slate-600">Area:</span> {share.project.project_area}</p>
                      )}
                      {share.project.preferred_designer && (
                        <p><span className="font-medium text-slate-600">Preferred Designer:</span> {share.project.preferred_designer}</p>
                      )}
                    </div>

                    {share.project.special_requirements && (
                      <div className="mt-3">
                        <p className="text-sm font-medium text-slate-700 mb-1">Special Requirements:</p>
                        <p className="text-sm text-slate-600">{share.project.special_requirements}</p>
                      </div>
                    )}

                    {projectQuotesForShare.length > 0 && (
                      <div className="mt-3">
                        <p className="mb-2 text-sm font-medium text-slate-700">Your Quotes ({projectQuotesForShare.length}):</p>
                        <div className="space-y-2">
                          {projectQuotesForShare.map((quote) => (
                            <div key={quote.id} className="rounded-lg border border-sky-200 bg-sky-50 p-3">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-medium text-sky-900">{quote.title}</p>
                                  <div className="mt-1 flex flex-wrap items-center gap-2">
                                    <p className="text-sm font-semibold text-sky-700">
                                      ₹{quote.total_amount.toLocaleString()}
                                    </p>
                                    {quote.status === 'rejected' ? (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">
                                        <XCircle className="h-3 w-3" />
                                        Rejected
                                      </span>
                                    ) : quote.customer_accepted ? (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                                        <CheckCircle className="h-3 w-3" />
                                        Accepted
                                      </span>
                                    ) : (
                                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                                        Pending
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setSelectedQuote(quote)}
                                  className="shrink-0 rounded-lg border border-sky-200 bg-white p-2 text-sky-700 hover:bg-sky-100"
                                  title="View Quote"
                                >
                                  <Eye className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-auto flex flex-wrap items-start justify-start gap-1 border-t border-slate-100 bg-slate-50/70 px-3 py-3">
                    <button
                      type="button"
                      onClick={() => navigate(`/generate-quote/${share.project_id}`)}
                      className={`${cardActionClass} ${actionTone.create}`}
                      title="Create Quotation"
                    >
                      <span className={`${cardActionIconClass} ${actionTone.createIcon}`}>
                        <FileText className="h-4 w-4" />
                      </span>
                      <span className={cardActionLabelClass}>Create Quotation</span>
                    </button>
                    {projectQuotesForShare.some(q => q.customer_accepted === true) && (
                      <button
                        type="button"
                        onClick={() => navigate(`/project-bill/${share.project_id}`)}
                        className={`${cardActionClass} ${actionTone.bill}`}
                        title="Manage Bill"
                      >
                        <span className={`${cardActionIconClass} ${actionTone.billIcon}`}>
                          <FileText className="h-4 w-4" />
                        </span>
                        <span className={cardActionLabelClass}>Bill</span>
                      </button>
                    )}
                    {share.project.email && (
                      <a
                        href={`mailto:${share.project.email}?subject=Regarding your ${share.project.project_name} project&body=Hi ${share.project.name},%0D%0A%0D%0AThank you for sharing your project details with me. I would love to discuss your ${share.project.project_name} project further.%0D%0A%0D%0ABest regards,%0D%0A${designer.name}`}
                        className={`${cardActionClass} ${actionTone.contact}`}
                        title="Contact Customer"
                      >
                        <span className={`${cardActionIconClass} ${actionTone.contactIcon}`}>
                          <Mail className="h-4 w-4" />
                        </span>
                        <span className={cardActionLabelClass}>Contact Customer</span>
                      </a>
                    )}
                    {share.project.phone && (
                      <a
                        href={`tel:${share.project.phone}`}
                        className={`${cardActionClass} ${actionTone.contact}`}
                        title="Call Customer"
                      >
                        <span className={`${cardActionIconClass} ${actionTone.contactIcon}`}>
                          <Phone className="h-4 w-4" />
                        </span>
                        <span className={cardActionLabelClass}>Call Customer</span>
                      </a>
                    )}
                  </div>
                </article>
              )})}
            </div>
          )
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

        {/* Items Table */}
        <div className="mb-6">
          <h4 className="font-semibold text-secondary-800 mb-3">Quote Items</h4>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Item</th>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700">Description</th>
                  <th className="text-right py-3 px-4 text-sm font-semibold text-gray-700">Qty</th>
                  <th className="text-right py-3 px-4 text-sm font-semibold text-gray-700">Unit Price</th>
                  <th className="text-right py-3 px-4 text-sm font-semibold text-gray-700">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {selectedQuote.items?.length > 0 ? selectedQuote.items.map((item) => (
                  <tr key={item.id} className="hover:bg-gray-50">
                    <td className="py-3 px-4 text-sm font-medium text-gray-800">{item.name}</td>
                    <td className="py-3 px-4 text-sm text-gray-600">{item.description}</td>
                    <td className="py-3 px-4 text-sm text-gray-600 text-right">{item.quantity} {item.unit}</td>
                    <td className="py-3 px-4 text-sm text-gray-600 text-right">₹{item.unit_price.toLocaleString('en-IN')}</td>
                    <td className="py-3 px-4 text-sm font-medium text-gray-800 text-right">₹{item.amount.toLocaleString('en-IN')}</td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={5} className="py-3 px-4 text-sm text-gray-500 text-center">No items available</td>
                  </tr>
                )}
              </tbody>
              <tfoot className="bg-gray-50">
                <tr>
                  <td colSpan={4} className="py-3 px-4 text-sm font-semibold text-gray-700 text-right">Subtotal</td>
                  <td className="py-3 px-4 text-sm font-semibold text-gray-700 text-right">₹{selectedQuote.subtotal.toLocaleString('en-IN')}</td>
                </tr>
                {selectedQuote.discount_amount > 0 && (
                  <tr>
                    <td colSpan={4} className="py-3 px-4 text-sm font-semibold text-gray-700 text-right">Discount</td>
                    <td className="py-3 px-4 text-sm font-semibold text-green-600 text-right">-₹{selectedQuote.discount_amount.toLocaleString('en-IN')}</td>
                  </tr>
                )}
                <tr>
                  <td colSpan={4} className="py-3 px-4 text-sm font-semibold text-gray-700 text-right">
                    Tax ({selectedQuote.tax_rate}%)
                  </td>
                  <td className="py-3 px-4 text-sm font-semibold text-gray-700 text-right">₹{selectedQuote.tax_amount.toLocaleString('en-IN')}</td>
                </tr>
                <tr>
                  <td colSpan={4} className="py-3 px-4 text-base font-bold text-secondary-800 text-right">Total</td>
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

        {selectedQuote.status === 'rejected' && selectedQuote.customer_feedback && (
          <div className="mb-6">
            <h4 className="font-semibold text-secondary-800 mb-3">Customer Feedback</h4>
            <div className="bg-red-50 border border-red-200 p-4 rounded-lg text-sm text-red-800">
              <div className="flex items-start space-x-2">
                <XCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium text-red-900 mb-1">This quote was rejected by the customer</p>
                  <p className="text-red-700">{selectedQuote.customer_feedback}</p>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            onClick={() => setSelectedQuote(null)}
            className="bg-gray-200 text-gray-800 px-4 py-2 rounded-lg font-medium hover:bg-gray-300"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  </div>
)}

      {/* Image Uploader Modal */}
      {showImageUploader && selectedProjectForUpload && (
        <ProjectImageUploader
          projectId={selectedProjectForUpload.id}
          projectName={selectedProjectForUpload.project_name}
          onClose={() => {
            setShowImageUploader(false);
            setSelectedProjectForUpload(null);
          }}
          onUploadComplete={() => {
            fetchProjects();
          }}
        />
      )}

    </div>
  );
};

export default CustomerProjects;