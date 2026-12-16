'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';

interface Module {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  enabled: boolean;
  category: string;
}

const colorMap: Record<string, string> = {
  red: 'bg-red-100 text-red-600',
  blue: 'bg-slate-100 text-slate-600',
  purple: 'bg-purple-100 text-purple-600',
  teal: 'bg-teal-100 text-teal-600',
  orange: 'bg-orange-100 text-orange-600',
  amber: 'bg-blue-100 text-blue-600',
  yellow: 'bg-yellow-100 text-yellow-600',
  indigo: 'bg-indigo-100 text-indigo-600',
  gray: 'bg-gray-100 text-gray-600'
};

export default function ModulesPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  // Only sections that really exist in the admin menu (see lib/admin-permissions.ts).
  const [modules, setModules] = useState<Module[]>([
    {
      id: 'notifications',
      name: 'Notifications',
      description: 'Messages to customers',
      icon: 'ri-notification-3-line',
      color: 'red',
      enabled: false,
      category: 'Customers'
    },
    {
      id: 'customer-insights',
      name: 'Customer Insights',
      description: 'Customer buying patterns',
      icon: 'ri-user-search-line',
      color: 'orange',
      enabled: false,
      category: 'Customers'
    },
    {
      id: 'blog',
      name: 'Blog',
      description: 'Write and publish journal posts',
      icon: 'ri-article-line',
      color: 'teal',
      enabled: false,
      category: 'Store'
    }
  ]);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');

  useEffect(() => {
    fetchModuleStates();
  }, []);

  const fetchModuleStates = async () => {
    try {
      const { data, error } = await supabase.from('store_modules').select('*');
      if (error) throw error;

      if (data) {
        setModules(prev => prev.map(m => {
          const dbState = data.find((d: any) => d.id === m.id);
          return dbState ? { ...m, enabled: dbState.enabled } : m;
        }));
      }
    } catch (err) {
      console.error('Error fetching modules:', err);
      setError('The current settings could not be loaded. Refresh the page to try again.');
    } finally {
      setLoading(false);
    }
  };

  const toggleModule = async (id: string, currentState: boolean) => {
    if (savingId) return;
    const newState = !currentState;
    setError('');
    setSavingId(id);

    // Show the change straight away; it is put back if saving fails.
    setModules(prev => prev.map(m => (m.id === id ? { ...m, enabled: newState } : m)));

    try {
      const { error } = await supabase
        .from('store_modules')
        .upsert({ id, enabled: newState, updated_at: new Date().toISOString() });

      if (error) {
        throw error;
      }

      // Reload so the admin menu picks up the change.
      window.location.reload();
    } catch (err) {
      console.error('Error updating module:', err);
      setModules(prev => prev.map(m => (m.id === id ? { ...m, enabled: currentState } : m)));
      setError('That change was not saved. Please try again.');
      setSavingId(null);
    }
  };

  const categories = ['all', ...Array.from(new Set(modules.map(m => m.category)))];

  const filteredModules = modules.filter(module => {
    const matchesSearch = module.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      module.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = filterCategory === 'all' || module.category === filterCategory;
    return matchesSearch && matchesCategory;
  });

  const groupedModules = filteredModules.reduce((acc, module) => {
    if (!acc[module.category]) {
      acc[module.category] = [];
    }
    acc[module.category].push(module);
    return acc;
  }, {} as Record<string, typeof modules>);

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-7xl mx-auto">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Modules</h1>
        <p className="text-gray-600 mb-8">Show or hide these sections in the admin menu.</p>

        {error && (
          <div className="mb-6 rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-800">{error}</div>
        )}

        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 mb-8">
          <div className="flex gap-4">
            <div className="flex-1 relative">
              <i className="ri-search-line absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"></i>
              <input
                type="text"
                placeholder="Search modules..."
                aria-label="Search modules"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-slate-500 outline-none"
              />
            </div>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              aria-label="Filter by group"
              className="p-2 border border-gray-300 rounded-lg outline-none"
            >
              {categories.map(c => <option key={c} value={c}>{c === 'all' ? 'All groups' : c}</option>)}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="text-center py-12 text-gray-600">Loading modules...</div>
        ) : filteredModules.length === 0 ? (
          <div className="text-center py-12 text-gray-600">No modules match your search.</div>
        ) : (
          <div className="space-y-10">
            {Object.entries(groupedModules).map(([category, items]) => (
              <div key={category}>
                <h2 className="text-xl font-bold text-gray-800 mb-4 border-l-4 border-slate-500 pl-3">{category}</h2>
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {items.map(module => (
                    <div key={module.id} className={`bg-white rounded-xl border-2 p-6 transition-all ${module.enabled ? 'border-slate-500 shadow-md' : 'border-gray-200 opacity-75'}`}>
                      <div className="flex justify-between items-start mb-4">
                        <div className={`w-12 h-12 rounded-lg flex items-center justify-center ${colorMap[module.color] || 'bg-gray-100 text-gray-600'}`}>
                          <i className={`${module.icon} text-2xl`}></i>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={module.enabled}
                          aria-label={`${module.enabled ? 'Hide' : 'Show'} ${module.name} in the admin menu`}
                          disabled={!!savingId}
                          onClick={() => toggleModule(module.id, module.enabled)}
                          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:cursor-wait ${module.enabled ? 'bg-slate-600' : 'bg-gray-300'}`}
                        >
                          <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${module.enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                        </button>
                      </div>
                      <h3 className="text-lg font-bold text-gray-900">{module.name}</h3>
                      <p className="text-sm text-gray-500 mt-1 h-10">{module.description}</p>
                      <div className="mt-4 pt-4 border-t border-gray-100 flex justify-between items-center">
                        <span className={`text-xs font-bold px-2 py-1 rounded-full ${module.enabled ? 'bg-slate-100 text-slate-700' : 'bg-gray-100 text-gray-600'}`}>
                          {savingId === module.id ? 'Saving...' : module.enabled ? 'Shown in menu' : 'Hidden from menu'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
