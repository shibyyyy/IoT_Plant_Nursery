// app/dashboard/page.tsx
'use client';

import React, { useState, useEffect, useRef } from 'react';
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { 
  useSettings,
  getDescriptiveTemperature,
  getDescriptiveSoilMoisture,
  getDescriptiveRain,
  getDescriptiveWaterLevel
} from './SettingsContext';
import { fetchDashboardDataAction, updatePlantNameAction } from './actions';

const metricConfig = {
  'Temperature': { color: '#b92b27', unit: '°C', domain: ['auto', 'auto'] as [any, any], tickFormatter: (val: number) => `${val}°C`, dataKey: 'temperature' },
  'Soil Moisture': { color: '#d9822b', unit: '%', domain: [0, 100] as [number, number], tickFormatter: (val: number) => `${val}%`, dataKey: 'soil' },
  'Rain': { color: '#3b4cb8', unit: '', domain: [0, 1] as [number, number], tickFormatter: (val: number) => val === 1 ? 'Raining' : 'Sunny', dataKey: 'rain' },
  'Water Tank': { color: '#788475', unit: '%', domain: [0, 100] as [number, number], tickFormatter: (val: number) => `${val}%`, dataKey: 'water_lvl' }
};

export default function DashboardPage() {
  const { readingStyle } = useSettings();
  
  const [isMounted, setIsMounted] = useState(false);
  const [loadingDb, setLoadingDb] = useState(true);
  
  const [username, setUsername] = useState('Loading...');
  const [nurseryName, setNurseryName] = useState('Letsugas');
  
  const [latestStats, setLatestStats] = useState({
    temperature: 24.0,
    soil: 65,
    rain: 0,
    water_lvl: 50,
    plant: 'Letsugas'
  });

  const [chartHistory, setChartHistory] = useState<any[]>([]);
  const [metricFilter, setMetricFilter] = useState<'Temperature' | 'Soil Moisture' | 'Rain' | 'Water Tank'>('Temperature');
  
  const [isEditingName, setIsEditingName] = useState(false);
  const [tempName, setTempName] = useState('Letsugas');

  const isFetchingRef = useRef(false);

  useEffect(() => {
    setIsMounted(true);

    async function loadData() {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;
      
      try {
        const res = await fetchDashboardDataAction(metricFilter);
        if (res.success) {
          setUsername(res.username);
          setLatestStats(res.latestStats);
          setNurseryName(res.latestStats.plant || 'Letsugas');
          setChartHistory(res.chartHistory);
        }
      } catch (err) {
        console.error("Dashboard fetch error:", err);
      } finally {
        setLoadingDb(false);
        isFetchingRef.current = false;
      }
    }

    loadData();

    const intervalId = setInterval(() => {
      loadData();
    }, 5000);

    return () => clearInterval(intervalId);

  }, [metricFilter]);

  const startEditing = () => { setTempName(nurseryName); setIsEditingName(true); };
  
  const handleSaveName = async () => { 
    if (tempName.trim()) {
      const newPlant = tempName.trim();
      setNurseryName(newPlant);
      setIsEditingName(false);
      
      const res = await updatePlantNameAction(newPlant);
      if (!res.success) {
        alert('Failed to update plant name in database.');
      }
    } else {
      setIsEditingName(false);
    }
  };

  const handleCancelEdit = () => { setTempName(nurseryName); setIsEditingName(false); };

  const { color: graphColor, unit: graphUnit, domain: graphDomain, tickFormatter } = metricConfig[metricFilter];

  const tempText = loadingDb 
    ? '...' : (readingStyle === 'Statistical' ? `${latestStats.temperature} °C` : getDescriptiveTemperature(latestStats.temperature));
  const soilText = loadingDb 
    ? '...' : (readingStyle === 'Statistical' ? `${latestStats.soil}%` : getDescriptiveSoilMoisture(latestStats.soil));
  const rainText = loadingDb 
    ? '...' : (readingStyle === 'Statistical' ? (latestStats.rain > 0 ? '1' : '0') : getDescriptiveRain(latestStats.rain));
  const waterText = loadingDb 
    ? '...' : (readingStyle === 'Statistical' ? `${latestStats.water_lvl}%` : getDescriptiveWaterLevel(latestStats.water_lvl));

  const getTextSizeClass = (text: string) => {
    if (text === '...' || readingStyle === 'Statistical') return 'text-3xl sm:text-4xl';
    if (text.length > 20) return 'text-lg sm:text-xl leading-snug break-words';
    if (text.length > 10) return 'text-xl sm:text-2xl leading-tight break-words';
    return 'text-2xl sm:text-3xl leading-tight break-words';
  };

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1">
      
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{username}</h1>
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        <div className="bg-[#b92b27] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden">
          <span className="text-xs font-medium uppercase opacity-95">Temperature</span>
          <span className={`font-extrabold tracking-tight ${getTextSizeClass(tempText)}`}>
            {tempText}
          </span>
        </div>
        <div className="bg-[#d9822b] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden">
          <span className="text-xs font-medium uppercase opacity-95">Soil Moisture</span>
          <span className={`font-extrabold tracking-tight ${getTextSizeClass(soilText)}`}>
            {soilText}
          </span>
        </div>
        <div className="bg-[#3b4cb8] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden">
          <span className="text-xs font-medium uppercase opacity-95">Rain</span>
          <span className={`font-extrabold tracking-tight ${getTextSizeClass(rainText)}`}>
            {rainText}
          </span>
        </div>
        <div className="bg-[#788475] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden">
          <span className="text-xs font-medium uppercase opacity-95">Water Tank</span>
          <span className={`font-extrabold tracking-tight ${getTextSizeClass(waterText)}`}>
            {waterText}
          </span>
        </div>
      </div>

      <div className="bg-white border border-gray-100 rounded-2xl p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4 mb-6">
          <div>
            <h2 className="text-base sm:text-lg font-bold">Environment trends</h2>
            <p className="text-xs text-gray-500">Live readings updating every 5 seconds</p>
          </div>
          <div className="flex items-center space-x-2 w-full sm:w-auto">
            <select value={metricFilter} onChange={(e) => setMetricFilter(e.target.value as any)} className="bg-gray-50 border border-gray-200 text-gray-700 text-xs sm:text-sm rounded-lg focus:ring-green-500 focus:border-green-500 p-2 outline-none font-medium cursor-pointer flex-1 sm:flex-none">
              <option value="Temperature">Temperature</option>
              <option value="Soil Moisture">Soil Moisture</option>
              <option value="Rain">Rain</option>
              <option value="Water Tank">Water Tank</option>
            </select>
          </div>
        </div>

        <div className="w-full h-64 sm:h-72 bg-gray-50/50 border border-gray-100 rounded-xl p-2 sm:p-4 flex items-center justify-center">
          {!isMounted ? (
            <span className="text-gray-400 text-sm font-medium">Loading chart...</span>
          ) : chartHistory.length === 0 ? (
            <span className="text-gray-400 text-sm font-medium">No recent trend data available.</span>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {metricFilter === 'Rain' ? (
                <BarChart data={chartHistory} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                  <XAxis dataKey="time" stroke="#9ca3af" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis domain={graphDomain} stroke="#9ca3af" fontSize={10} tickLine={false} axisLine={false} tickFormatter={tickFormatter} width={50} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: '12px' }} 
                    formatter={(value: any) => [value === 1 ? 'Raining' : 'Sunny', 'Status']} 
                  />
                  <Bar dataKey="value" fill={graphColor} radius={[6, 6, 0, 0]} barSize={30} />
                </BarChart>
              ) : (
                <AreaChart data={chartHistory} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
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
          )}
        </div>
      </div>
    </main>
  );
}