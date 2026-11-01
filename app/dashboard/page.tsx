// app/dashboard/page.tsx
'use client';

import React, { useState } from 'react';
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { useSettings } from './SettingsContext'; // <-- Import the context

// Mock Data for Rain Level measuring duration (in hours) per category
const graphData = {
  'Today': {
    'Temperature': [ { time: '00:00', value: 24.2 }, { time: '06:00', value: 24.0 }, { time: '12:00', value: 27.8 }, { time: '18:00', value: 26.5 }, { time: '24:00', value: 24.5 } ],
    'Soil Moisture': [ { time: '00:00', value: 65 }, { time: '06:00', value: 65 }, { time: '12:00', value: 45 }, { time: '18:00', value: 48 }, { time: '24:00', value: 60 } ],
    'Rain Level': [ { status: 'Sunny', duration: 20 }, { status: 'Raining', duration: 4 } ]
  },
  'This Week': {
    'Temperature': [ { time: 'Mon', value: 25.1 }, { time: 'Wed', value: 27.5 }, { time: 'Fri', value: 25.9 }, { time: 'Sun', value: 26.1 } ],
    'Soil Moisture': [ { time: 'Mon', value: 55 }, { time: 'Wed', value: 45 }, { time: 'Fri', value: 65 }, { time: 'Sun', value: 60 } ],
    'Rain Level': [ { status: 'Sunny', duration: 120 }, { status: 'Raining', duration: 48 } ]
  },
  'This Month': {
    'Temperature': [ { time: 'Week 1', value: 25.5 }, { time: 'Week 2', value: 26.8 }, { time: 'Week 3', value: 24.2 }, { time: 'Week 4', value: 27.1 } ],
    'Soil Moisture': [ { time: 'Week 1', value: 60 }, { time: 'Week 2', value: 52 }, { time: 'Week 3', value: 68 }, { time: 'Week 4', value: 48 } ],
    'Rain Level': [ { status: 'Sunny', duration: 520 }, { status: 'Raining', duration: 200 } ]
  }
};

const metricConfig = {
  'Temperature': { color: '#b92b27', unit: '°C', domain: ['auto', 'auto'] as [any, any], tickFormatter: (val: number) => `${val}°C` },
  'Soil Moisture': { color: '#d9822b', unit: '%', domain: [0, 100] as [number, number], tickFormatter: (val: number) => `${val}%` },
  'Rain Level': { color: '#3b4cb8', unit: ' hrs', domain: [0, 'dataMax'] as [number, string], tickFormatter: (val: number) => `${val}h` }
};

export default function DashboardPage() {
  const { readingStyle } = useSettings(); // <-- Get global setting
  
  const [timeFilter, setTimeFilter] = useState<'Today' | 'This Week' | 'This Month'>('Today');
  const [metricFilter, setMetricFilter] = useState<'Temperature' | 'Soil Moisture' | 'Rain Level'>('Temperature');

  const [nurseryName, setNurseryName] = useState('Letsugas');
  const [isEditingName, setIsEditingName] = useState(false);
  const [tempName, setTempName] = useState('Letsugas');

  const startEditing = () => { setTempName(nurseryName); setIsEditingName(true); };
  const handleSaveName = () => { if (tempName.trim()) setNurseryName(tempName.trim()); setIsEditingName(false); };
  const handleCancelEdit = () => { setTempName(nurseryName); setIsEditingName(false); };

  const currentGraphData = graphData[timeFilter][metricFilter];
  const { color: graphColor, unit: graphUnit, domain: graphDomain, tickFormatter } = metricConfig[metricFilter];

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">User</h1>
          <div className="flex items-center space-x-3 mt-1 flex-wrap gap-y-2">
            <span className="text-sm font-medium text-gray-500">Live Environment</span>
            {!isEditingName ? (
              <div className="flex items-center space-x-2 relative z-10">
                <button type="button" onClick={startEditing} className="flex items-center text-xs font-bold bg-green-100 text-green-700 hover:bg-green-200 px-2.5 py-1 rounded-md transition-colors cursor-pointer">✓ Edit</button>
                <span className="text-sm text-gray-700 font-mono font-semibold bg-white border border-gray-200 px-2 py-0.5 rounded shadow-sm">{nurseryName}</span>
              </div>
            ) : (
              <form onSubmit={(e) => { e.preventDefault(); handleSaveName(); }} className="flex items-center space-x-2">
                <input type="text" value={tempName} onChange={(e) => setTempName(e.target.value)} className="text-sm font-mono font-semibold px-2 py-1 border border-green-500 rounded focus:outline-none focus:ring-1 focus:ring-green-500 bg-white" autoFocus />
                <button type="submit" className="text-xs font-bold bg-black text-white px-3 py-1.5 rounded-md hover:bg-gray-800 transition-colors">Save</button>
                <button type="button" onClick={handleCancelEdit} className="text-xs font-bold bg-gray-200 text-gray-700 px-3 py-1.5 rounded-md hover:bg-gray-300 transition-colors">Cancel</button>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* METRIC CARDS COMPLEMENTING GREEN & WHITE THEME */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        <div className="bg-[#b92b27] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36">
          <span className="text-xs font-medium uppercase opacity-90">Temperature</span>
          <span className="text-3xl sm:text-4xl font-extrabold tracking-tight">{readingStyle === 'Statistical' ? '24 C' : 'Maaraw'}</span>
        </div>
        <div className="bg-[#d9822b] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36">
          <span className="text-xs font-medium uppercase opacity-90">Soil Moisture</span>
          <span className="text-3xl sm:text-4xl font-extrabold tracking-tight">{readingStyle === 'Statistical' ? 'Basa%' : 'Basa'}</span>
        </div>
        <div className="bg-[#3b4cb8] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36">
          <span className="text-xs font-medium uppercase opacity-90">Rain Level</span>
          <span className="text-3xl sm:text-4xl font-extrabold tracking-tight">{readingStyle === 'Statistical' ? 'Maaraw' : 'Walang ulan'}</span>
        </div>
        <div className="bg-[#788475] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36">
          <span className="text-xs font-medium uppercase opacity-90">Water Tank</span>
          <span className="text-3xl sm:text-4xl font-extrabold tracking-tight">{readingStyle === 'Statistical' ? '50%' : 'Kalahati'}</span>
        </div>
      </div>

      {/* ENVIRONMENT TRENDS */}
      <div className="bg-white border border-gray-100 rounded-2xl p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4 mb-6">
          <div>
            <h2 className="text-base sm:text-lg font-bold">Environment trends</h2>
            <p className="text-xs text-gray-500">Average readings across all 4 propagation zones</p>
          </div>
          <div className="flex items-center space-x-2 w-full sm:w-auto">
            <select value={metricFilter} onChange={(e) => setMetricFilter(e.target.value as any)} className="bg-gray-50 border border-gray-200 text-gray-700 text-xs sm:text-sm rounded-lg focus:ring-green-500 focus:border-green-500 p-2 outline-none font-medium cursor-pointer flex-1 sm:flex-none">
              <option value="Temperature">Temperature</option>
              <option value="Soil Moisture">Soil Moisture</option>
              <option value="Rain Level">Rain Level</option>
            </select>
            <select value={timeFilter} onChange={(e) => setTimeFilter(e.target.value as any)} className="bg-gray-50 border border-gray-200 text-gray-700 text-xs sm:text-sm rounded-lg focus:ring-green-500 focus:border-green-500 p-2 outline-none font-medium cursor-pointer flex-1 sm:flex-none">
              <option value="Today">Today</option>
              <option value="This Week">This Week</option>
              <option value="This Month">This Month</option>
            </select>
          </div>
        </div>

        <div className="w-full h-64 sm:h-72 bg-gray-50/50 border border-gray-100 rounded-xl p-2 sm:p-4">
          <ResponsiveContainer width="100%" height="100%">
            {metricFilter === 'Rain Level' ? (
              /* Bar Chart for Total Duration (Sunny vs Raining) with `as any` type bypass */
              <BarChart data={currentGraphData as any} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                <XAxis dataKey="status" stroke="#9ca3af" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis domain={graphDomain} stroke="#9ca3af" fontSize={10} tickLine={false} axisLine={false} tickFormatter={tickFormatter} width={50} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: '12px' }} 
                  formatter={(value: any) => [`${value} hours`, 'Total Duration']} 
                />
                <Bar dataKey="duration" fill={graphColor} radius={[6, 6, 0, 0]} barSize={60} />
              </BarChart>
            ) : (
              /* Area Chart for Temperature & Soil Moisture */
              <AreaChart data={currentGraphData as any} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={graphColor} stopOpacity={0.3}/>
                    <stop offset="95%" stopColor={graphColor} stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <XAxis dataKey="time" stroke="#9ca3af" fontSize={10} tickLine={false} axisLine={false} />
                {/* @ts-ignore */}
                <YAxis domain={graphDomain} stroke="#9ca3af" fontSize={10} tickLine={false} axisLine={false} unit={graphUnit} />
                <Tooltip contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: '12px' }} formatter={(value) => [`${value}${graphUnit}`, metricFilter]} />
                <Area type="monotone" dataKey="value" stroke={graphColor} strokeWidth={2} fillOpacity={1} fill="url(#colorGradient)" />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    </main>
  );
}