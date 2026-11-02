// app/dashboard/manual-controller/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { logCareActivityAction, handleModeToggleAction } from './actions';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
const supabase = createClient(supabaseUrl, supabaseKey);

const metricConfig: Record<string, { unit: string, domain: [any, any], tickFormatter: (val: number) => string, safeText: string, dangerText: string }> = {
  'Temperature': { 
    unit: '°C', 
    domain: ['auto', 'auto'], 
    tickFormatter: (val: number) => `${val}°C`,
    safeText: '22–28°C',
    dangerText: '> 32°C'
  },
  'Soil Moisture': { 
    unit: '%', 
    domain: [0, 100], 
    tickFormatter: (val: number) => `${val}%`,
    safeText: '50–70%',
    dangerText: '< 30% or > 80%'
  },
  'Rain Detection': { 
    unit: '', 
    domain: [0, 1], 
    tickFormatter: (val: number) => val === 1 ? 'Raining' : 'Sunny',
    safeText: 'Sunny',
    dangerText: 'Raining'
  },
  'Water Reservoir': { 
    unit: '%', 
    domain: [0, 100], 
    tickFormatter: (val: number) => `${val}%`,
    safeText: '> 40%',
    dangerText: '< 30%'
  }
};

export default function ManualControllerPage() {
  const [isMounted, setIsMounted] = useState(false);
  const [isManualControl, setIsManualControl] = useState(true);
  const [pumpState, setPumpState] = useState(false);
  const [pumpTimer, setPumpTimer] = useState(30);
  const [shadeState, setShadeState] = useState(false);
  const [powerState, setPowerState] = useState(false);
  
  const [currentAccID, setCurrentAccID] = useState<number>(1);

  // Graph & Telemetry state
  const [selectedParameter, setSelectedParameter] = useState<'Temperature' | 'Soil Moisture' | 'Rain Detection' | 'Water Reservoir'>('Temperature');
  const [selectedTimeline, setSelectedTimeline] = useState('24h');
  const [envData, setEnvData] = useState<any[]>([]);
  const [isFetching, setIsFetching] = useState(true);

  // Load from localStorage only after component mounts on client to avoid hydration mismatch
  useEffect(() => {
    setIsMounted(true);

    if (typeof window !== 'undefined') {
      const savedManual = localStorage.getItem('sproutly_isManualControl');
      if (savedManual !== null) setIsManualControl(JSON.parse(savedManual));

      const savedPump = localStorage.getItem('sproutly_pumpState');
      if (savedPump !== null) setPumpState(JSON.parse(savedPump));

      const savedTimer = localStorage.getItem('sproutly_pumpTimer');
      if (savedTimer !== null) setPumpTimer(JSON.parse(savedTimer));

      const savedShade = localStorage.getItem('sproutly_shadeState');
      if (savedShade !== null) setShadeState(JSON.parse(savedShade));

      const savedPower = localStorage.getItem('sproutly_powerState');
      if (savedPower !== null) setPowerState(JSON.parse(savedPower));
    }

    async function fetchUserAcc() {
      function getCookie(name: string) {
        const value = `; ${document.cookie}`;
        const parts = value.split(`; ${name}=`);
        if (parts.length === 2) return parts.pop()?.split(';').shift();
      }

      const loggedInUsername = getCookie('sproutly_session') || 'admin';
      const { data } = await supabase
        .from('UserAcc')
        .select('AccID')
        .eq('username', loggedInUsername)
        .maybeSingle();

      if (data) {
        setCurrentAccID(data.AccID);
      }
    }

    fetchUserAcc();
  }, []);

  // Sync state changes to localStorage whenever they update
  useEffect(() => {
    if (!isMounted) return;
    localStorage.setItem('sproutly_isManualControl', JSON.stringify(isManualControl));
    localStorage.setItem('sproutly_pumpState', JSON.stringify(pumpState));
    localStorage.setItem('sproutly_pumpTimer', JSON.stringify(pumpTimer));
    localStorage.setItem('sproutly_shadeState', JSON.stringify(shadeState));
    localStorage.setItem('sproutly_powerState', JSON.stringify(powerState));
  }, [isMounted, isManualControl, pumpState, pumpTimer, shadeState, powerState]);

  const handleTogglePump = async () => {
    if (!isManualControl) return;
    const newState = !pumpState;
    setPumpState(newState);
    await logCareActivityAction(`Water pump turned ${newState ? 'ON' : 'OFF'}`, currentAccID);
  };

  const handleAdjustTimer = async (amount: number) => {
    if (!isManualControl) return;
    let newTimer = pumpTimer;
    setPumpTimer(prev => {
      const newVal = prev + amount;
      newTimer = newVal >= 0 && newVal <= 60 ? newVal : prev;
      return newTimer;
    });
    if (newTimer !== pumpTimer) {
      await logCareActivityAction(`Water pump timer adjusted to ${newTimer} seconds`, currentAccID);
    }
  };

  const handleTogglePower = async () => {
    if (!isManualControl) return;
    const newState = !powerState;
    setPowerState(newState);
    await logCareActivityAction(`Main Power Switch turned ${newState ? 'ON' : 'OFF'}`, currentAccID);
  };

  const handleToggleShade = async () => {
    if (!isManualControl) return;
    const newState = !shadeState;
    setShadeState(newState);
    await logCareActivityAction(`Sun shade set to ${newState ? 'RUNNING' : 'CLOSED'}`, currentAccID);
  };

  const handleToggleMode = async () => {
    const newState = !isManualControl;
    setIsManualControl(newState);

    if (!newState) {
      setPumpState(false);
      setShadeState(false);
      setPowerState(false);
    }

    await handleModeToggleAction(newState, currentAccID);
  };

  const fetchTelemetry = async () => {
    try {
      const now = new Date();
      let timeAgo = new Date();
      if (selectedTimeline === '1h') timeAgo.setHours(now.getHours() - 1);
      if (selectedTimeline === '6h') timeAgo.setHours(now.getHours() - 6);
      if (selectedTimeline === '24h') timeAgo.setHours(now.getHours() - 24);
      if (selectedTimeline === '7d') timeAgo.setDate(now.getDate() - 7);

      const { data, error } = await supabase
        .from('EnvParam')
        .select('*')
        .gte('created_at', timeAgo.toISOString())
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && data) {
        setEnvData(data.reverse());
      } else {
        console.error('Error fetching telemetry:', error);
      }
    } catch (err) {
      console.error('Unexpected error fetching telemetry:', err);
    } finally {
      setIsFetching(false);
    }
  };

  useEffect(() => {
    setIsFetching(true);
    fetchTelemetry();
    const intervalId = setInterval(fetchTelemetry, 10000);
    return () => clearInterval(intervalId);
  }, [selectedTimeline]); 

  const getParamValue = (record: any, param: string) => {
    switch (param) {
      case 'Temperature': return record.temperature || record.temp || record.Temp || 0;
      case 'Soil Moisture': return record.soil || record.soil_moisture || record.soilMoisture || 0;
      case 'Rain Detection': return record.rain || record.rain_detection || record.rainDetection || 0;
      case 'Water Reservoir': return record.water_lvl || record.water_level || record.water_reservoir || 0;
      default: return 0;
    }
  };

  const chartHistory = envData.map(record => {
    const date = new Date(record.created_at);
    return {
      time: selectedTimeline === '7d' 
        ? `${date.getDate()}/${date.getMonth() + 1}` 
        : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      value: getParamValue(record, selectedParameter),
    };
  });

  const getDynamicGraphColor = (param: string, history: any[]) => {
    if (history.length === 0) return '#22c55e';
    const latestVal = Number(history[history.length - 1].value);

    if (param === 'Temperature') {
      if (latestVal >= 22 && latestVal <= 28) return '#22c55e';
      if (latestVal > 32) return '#ef4444';
      return '#f59e0b';
    }

    if (param === 'Soil Moisture') {
      if (latestVal >= 50 && latestVal <= 70) return '#22c55e';
      if (latestVal < 30 || latestVal > 80) return '#ef4444';
      return '#f59e0b';
    }

    if (param === 'Water Reservoir') {
      if (latestVal >= 40) return '#22c55e';
      if (latestVal < 30) return '#ef4444';
      return '#f59e0b';
    }

    if (param === 'Rain Detection') {
      return latestVal === 1 ? '#ef4444' : '#22c55e';
    }

    return '#22c55e';
  };

  const activeGraphColor = getDynamicGraphColor(selectedParameter, chartHistory);
  const { unit: graphUnit, domain: graphDomain, tickFormatter, safeText, dangerText } = metricConfig[selectedParameter];

  if (!isMounted) {
    return null; // Prevent server/client render mismatch during initial hydration
  }

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1 bg-gray-50/30">
      
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">Manual controller</h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1">Direct, precise control of your growing environment.</p>
      </div>

      <div className="bg-[#f2f8eb] border border-[#dcedc8] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-sm">
        <div className="flex items-center space-x-3">
          <svg className="w-5 h-5 text-green-700 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
          </svg>
          <span className="font-bold text-xs sm:text-sm text-gray-800">
            {isManualControl ? "You're in manual control" : "You're in automatic mode (Controls Disabled & Reset)"}
          </span>
        </div>
        <div className="flex items-center justify-between sm:justify-end space-x-3 border-t sm:border-t-0 pt-2 sm:pt-0 border-green-200">
          <span className="text-[10px] sm:text-xs font-extrabold text-gray-800 uppercase tracking-wider">Automatic - Manual</span>
          <button onClick={handleToggleMode} className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none shrink-0 cursor-pointer ${isManualControl ? 'bg-green-500' : 'bg-gray-300'}`}>
            <div className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${isManualControl ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>
      </div>

      <div className={`transition-opacity duration-300 ${!isManualControl ? 'opacity-50 pointer-events-none select-none' : ''}`}>
        <h2 className="text-base sm:text-lg font-extrabold text-gray-900 mb-4">Equipment controls</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          
          <div className="bg-white border border-gray-100 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between h-40 sm:h-44 transition-shadow hover:shadow-md">
            <div className="flex justify-between items-start">
              <span className="font-bold text-gray-900 text-base sm:text-lg">Water pump</span>
              <div className="flex items-center space-x-2 bg-gray-50 border border-gray-100 px-2.5 py-1.5 rounded-lg">
                <span className="text-[10px] sm:text-xs font-bold text-gray-800 flex items-center uppercase tracking-wide">
                  {pumpState ? <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5"></span> : <span className="w-2 h-2 rounded-full bg-gray-400 mr-1.5"></span>}
                  {pumpState ? 'ON' : 'OFF'}
                </span>
                <div className="h-4 w-px bg-gray-200 mx-1"></div>
                <button onClick={handleTogglePump} disabled={!isManualControl} className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none cursor-pointer ${pumpState ? 'bg-green-500' : 'bg-gray-200'}`}>
                  <div className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${pumpState ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>
            
            <div className="flex justify-between items-end mt-auto">
              <span className="text-xl sm:text-2xl font-extrabold text-gray-900">0.5 L/min</span>
              <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden h-9 sm:h-10 shadow-sm bg-white">
                <button onClick={() => handleAdjustTimer(-5)} disabled={!isManualControl} className="px-3 h-full bg-gray-50 hover:bg-gray-100 text-gray-600 font-bold transition-colors cursor-pointer">-</button>
                <span className="px-3 h-full flex items-center justify-center text-xs sm:text-sm font-bold text-gray-800 border-x border-gray-200 min-w-[50px]">{pumpTimer} s</span>
                <button onClick={() => handleAdjustTimer(5)} disabled={!isManualControl} className="px-3 h-full bg-gray-50 hover:bg-gray-100 text-gray-600 font-bold transition-colors cursor-pointer">+</button>
              </div>
            </div>
          </div>

          <div className="bg-white border border-gray-100 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between h-40 sm:h-44 transition-shadow hover:shadow-md">
            <div className="flex justify-between items-start">
              <span className="font-bold text-gray-900 text-base sm:text-lg">Power Switch</span>
              <div className="flex items-center space-x-2 bg-gray-50 border border-gray-100 px-2.5 py-1.5 rounded-lg">
                <span className="text-[10px] sm:text-xs font-bold text-gray-800 flex items-center uppercase tracking-wide">
                  {powerState ? <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5"></span> : <span className="w-2 h-2 rounded-full bg-gray-400 mr-1.5"></span>}
                  {powerState ? 'ON' : 'OFF'}
                </span>
                <div className="h-4 w-px bg-gray-200 mx-1"></div>
                <button onClick={handleTogglePower} disabled={!isManualControl} className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none cursor-pointer ${powerState ? 'bg-green-500' : 'bg-gray-200'}`}>
                  <div className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${powerState ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>

            <div className="flex justify-between items-end mt-auto">
              <span className="text-xs sm:text-sm font-medium text-gray-500">Main System Power</span>
            </div>
          </div>

          <div className="bg-white border border-gray-100 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between h-40 sm:h-44 transition-shadow hover:shadow-md">
            <div className="flex justify-between items-start">
              <span className="font-bold text-gray-900 text-base sm:text-lg">Sun shade</span>
              <div className="flex items-center space-x-2 bg-gray-50 border border-gray-100 px-2.5 py-1.5 rounded-lg">
                <span className="text-[10px] sm:text-xs font-bold text-gray-800 flex items-center uppercase tracking-wide">
                  {shadeState ? <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5"></span> : <span className="w-2 h-2 rounded-full bg-gray-400 mr-1.5"></span>}
                  {shadeState ? 'RUNNING' : 'CLOSED'}
                </span>
                <div className="h-4 w-px bg-gray-200 mx-1"></div>
                <button onClick={handleToggleShade} disabled={!isManualControl} className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none cursor-pointer ${shadeState ? 'bg-green-500' : 'bg-gray-200'}`}>
                  <div className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${shadeState ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>

            <div className="flex justify-between items-end mt-auto">
              <span className="text-xs sm:text-sm font-medium text-gray-500">Canopy Control</span>
            </div>
          </div>

        </div>
      </div>

      <div className="bg-white border border-gray-100 rounded-2xl p-5 sm:p-6 shadow-sm mt-8">
        
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
          
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 flex-wrap">
            <div className="flex items-center space-x-2">
              <h2 className="text-base sm:text-lg font-extrabold text-gray-900">Environment</h2>
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-green-500"></span>
              </span>
            </div>
            
            <select 
              value={selectedParameter}
              onChange={(e) => setSelectedParameter(e.target.value as any)}
              className="bg-gray-50 border border-gray-200 text-gray-800 text-xs sm:text-sm rounded-xl px-3.5 py-2 outline-none font-bold cursor-pointer focus:ring-2 focus:ring-green-500 transition-shadow shadow-sm"
            >
              <option value="Temperature">Temperature</option>
              <option value="Soil Moisture">Soil Moisture</option>
              <option value="Rain Detection">Rain</option>
              <option value="Water Reservoir">Water Tank</option>
            </select>

            <div className="flex items-center space-x-2 text-xs font-semibold">
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                <span className="w-2 h-2 rounded-full bg-emerald-500 mr-1.5"></span>
                Safe: {safeText}
              </span>
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-red-50 text-red-600 border border-red-200/80">
                <span className="w-2 h-2 rounded-full bg-red-500 mr-1.5"></span>
                Danger: {dangerText}
              </span>
            </div>
          </div>

          <div className="flex bg-gray-50 p-1 rounded-xl border border-gray-200 shadow-inner self-start lg:self-auto">
            {['1h', '6h', '24h', '7d'].map((time) => (
              <button
                key={time}
                onClick={() => setSelectedTimeline(time)}
                className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  selectedTimeline === time 
                    ? 'bg-white text-gray-900 shadow-sm border border-gray-200' 
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {time}
              </button>
            ))}
          </div>

        </div>

        <div className="w-full h-64 sm:h-72 bg-gray-50/50 border border-gray-100 rounded-xl p-2 sm:p-4 relative">
          
          {isFetching && chartHistory.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400 font-medium">
              Syncing telemetry...
            </div>
          ) : chartHistory.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400 font-medium">
              No telemetry recorded in this timeframe.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {selectedParameter === 'Rain Detection' ? (
                <BarChart data={chartHistory} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                  <XAxis dataKey="time" stroke="#9ca3af" fontSize={12} tickLine={false} axisLine={false} />
                  {/* @ts-ignore */}
                  <YAxis domain={graphDomain} stroke="#9ca3af" fontSize={10} tickLine={false} axisLine={false} tickFormatter={tickFormatter} width={50} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: '12px' }} 
                    formatter={(value: any) => [value === 1 ? 'Raining' : 'Sunny', 'Status']} 
                  />
                  <Bar dataKey="value" fill={activeGraphColor} radius={[6, 6, 0, 0]} barSize={30} />
                </BarChart>
              ) : (
                <AreaChart data={chartHistory} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dynamicGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={activeGraphColor} stopOpacity={0.35}/>
                      <stop offset="95%" stopColor={activeGraphColor} stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="time" stroke="#9ca3af" fontSize={10} tickLine={false} axisLine={false} />
                  {/* @ts-ignore */}
                  <YAxis domain={graphDomain} stroke="#9ca3af" fontSize={10} tickLine={false} axisLine={false} unit={graphUnit} />
                  <Tooltip contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: '12px' }} formatter={(value) => [`${value}${graphUnit}`, selectedParameter]} />
                  <Area type="monotone" dataKey="value" stroke={activeGraphColor} strokeWidth={2.5} fillOpacity={1} fill="url(#dynamicGradient)" />
                </AreaChart>
              )}
            </ResponsiveContainer>
          )}
        </div>
      </div>

    </main>
  );
}