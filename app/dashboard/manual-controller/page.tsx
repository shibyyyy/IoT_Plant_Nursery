// app/dashboard/manual-controller/page.tsx
'use client';

import React, { useState } from 'react';

export default function ManualControllerPage() {
  const [isManualControl, setIsManualControl] = useState(true);
  const [pumpState, setPumpState] = useState(false);
  const [pumpTimer, setPumpTimer] = useState(30);
  const [shadeState, setShadeState] = useState(true);
  const [powerState, setPowerState] = useState(true);

  const adjustTimer = (amount: number) => {
    setPumpTimer(prev => {
      const newVal = prev + amount;
      return newVal >= 0 && newVal <= 60 ? newVal : prev;
    });
  };

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1">
      {/* Header Title */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Manual controller</h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1">Direct, precise control of your growing environment.</p>
      </div>

      {/* Status Banner - Fixed to wrap cleanly on mobile */}
      <div className="bg-[#f2f8eb] border border-[#dcedc8] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center space-x-3">
          <svg className="w-5 h-5 text-green-700 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
          </svg>
          <span className="font-medium text-xs sm:text-sm text-gray-800">You're in manual control</span>
        </div>
        <div className="flex items-center justify-between sm:justify-end space-x-3 border-t sm:border-t-0 pt-2 sm:pt-0 border-green-200">
          <span className="text-[10px] sm:text-xs font-bold text-gray-800 uppercase tracking-wide">Automatic - Manual</span>
          <button onClick={() => setIsManualControl(!isManualControl)} className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none shrink-0 ${isManualControl ? 'bg-green-500' : 'bg-gray-300'}`}>
            <div className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${isManualControl ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>
      </div>

      {/* Environmental Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        <div className="bg-[#e53935] text-white p-5 rounded-2xl shadow-md flex flex-col justify-between h-36 sm:h-40">
          <div className="flex justify-between items-start"><span className="text-xs sm:text-sm font-medium">Temperature</span></div>
          <div><span className="text-3xl sm:text-4xl font-extrabold tracking-tight">26.4 <span className="text-lg sm:text-xl font-semibold">°C</span></span></div>
          <div className="flex items-center space-x-2 text-[11px] sm:text-xs font-medium mt-2"><span className="w-2 h-2 rounded-full bg-green-400"></span><span>Within target - 24-28°C</span></div>
        </div>
        <div className="bg-[#f59e0b] text-white p-5 rounded-2xl shadow-md flex flex-col justify-between h-36 sm:h-40">
          <div className="flex justify-between items-start"><span className="text-xs sm:text-sm font-medium">Soil moisture</span></div>
          <div><span className="text-3xl sm:text-4xl font-extrabold tracking-tight">32 <span className="text-lg sm:text-xl font-semibold">%</span></span></div>
          <div className="flex items-center space-x-2 text-[11px] sm:text-xs font-medium mt-2 text-orange-50"><span className="w-2 h-2 rounded-full bg-yellow-300"></span><span>Below 40% target - Needs water</span></div>
        </div>
        <div className="bg-[#8ca115] text-white p-5 rounded-2xl shadow-md flex flex-col justify-between h-36 sm:h-40">
          <div className="flex justify-between items-start"><span className="text-xs sm:text-sm font-medium">Rain Detection</span></div>
          <div><span className="text-3xl sm:text-4xl font-extrabold tracking-tight">72 <span className="text-lg sm:text-xl font-semibold">%</span></span></div>
          <div className="flex items-center space-x-2 text-[11px] sm:text-xs font-medium mt-2"><span className="w-2 h-2 rounded-full bg-green-400"></span><span>Within target - 65-80%</span></div>
        </div>
        <div className="bg-[#3f51b5] text-white p-5 rounded-2xl shadow-md flex flex-col justify-between h-36 sm:h-40">
          <div className="flex justify-between items-start"><span className="text-xs sm:text-sm font-medium">Water Reservoir</span></div>
          <div><span className="text-3xl sm:text-4xl font-extrabold tracking-tight">24 <span className="text-lg sm:text-xl font-semibold">%</span></span></div>
          <div className="flex items-center space-x-2 text-[11px] sm:text-xs font-medium mt-2"><span className="w-2 h-2 rounded-full bg-green-400"></span><span>Refill soon - Cutoff at 15%</span></div>
        </div>
      </div>

      {/* Controls Section */}
      <div>
        <h2 className="text-base sm:text-lg font-bold text-gray-800 mb-4">Equipment controls</h2>
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          
          {/* Water Pump */}
          <div className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between h-40 sm:h-44">
            <div className="flex justify-between items-start">
              <span className="font-bold text-gray-800 text-base sm:text-lg">Water pump</span>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-gray-500">{pumpState ? 'On' : 'Off'}</span>
                <button onClick={() => setPumpState(!pumpState)} className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none ${pumpState ? 'bg-green-500' : 'bg-gray-200'}`}>
                  <div className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${pumpState ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>
            
            <div className="flex justify-between items-end mt-auto">
              <span className="text-xl sm:text-2xl font-bold text-gray-800">0.5 L/min</span>
              <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden h-9 sm:h-10 shadow-sm">
                <button onClick={() => adjustTimer(-5)} className="px-2.5 sm:px-3 h-full bg-gray-50 hover:bg-gray-100 text-gray-500 font-medium transition-colors">-</button>
                <span className="px-2.5 sm:px-3 h-full flex items-center justify-center text-xs sm:text-sm font-bold text-gray-700 border-x border-gray-200 min-w-[45px]">{pumpTimer} s</span>
                <button onClick={() => adjustTimer(5)} className="px-2.5 sm:px-3 h-full bg-gray-50 hover:bg-gray-100 text-gray-500 font-medium transition-colors">+</button>
              </div>
            </div>
          </div>

          {/* Power Switch */}
          <div className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between h-40 sm:h-44">
            <div className="flex justify-between items-start">
              <span className="font-bold text-gray-800 text-base sm:text-lg">Power Switch</span>
              <div className="flex items-center space-x-2 bg-gray-50 border border-gray-100 px-2.5 py-1.5 rounded-lg">
                <span className="text-[10px] sm:text-xs font-bold text-gray-800 flex items-center uppercase tracking-wide">
                  {powerState ? <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5"></span> : <span className="w-2 h-2 rounded-full bg-gray-400 mr-1.5"></span>}
                  {powerState ? 'ON' : 'OFF'}
                </span>
                <div className="h-4 w-px bg-gray-300 mx-1"></div>
                <button onClick={() => setPowerState(!powerState)} className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none ${powerState ? 'bg-green-500' : 'bg-gray-200'}`}>
                  <div className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${powerState ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>

            <div className="flex justify-between items-end mt-auto">
              <span className="text-xs sm:text-sm font-medium text-gray-400">Main System Power</span>
            </div>
          </div>

          {/* Sun Shade */}
          <div className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between h-40 sm:h-44">
            <div className="flex justify-between items-start">
              <span className="font-bold text-gray-800 text-base sm:text-lg">Sun shade</span>
              <div className="flex items-center space-x-2 bg-gray-50 border border-gray-100 px-2.5 py-1.5 rounded-lg">
                <span className="text-[10px] sm:text-xs font-bold text-gray-800 flex items-center">
                  {shadeState ? <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5"></span> : <span className="w-2 h-2 rounded-full bg-gray-400 mr-1.5"></span>}
                  {shadeState ? 'Running' : 'Closed'}
                </span>
                <div className="h-4 w-px bg-gray-300 mx-1"></div>
                <button onClick={() => setShadeState(!shadeState)} className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none ${shadeState ? 'bg-green-500' : 'bg-gray-200'}`}>
                  <div className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${shadeState ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>

            <div className="flex justify-between items-end mt-auto">
              <span className="text-xs sm:text-sm font-medium text-gray-400">Canopy Control</span>
            </div>
          </div>

        </div>
      </div>

      {/* Safety & operating limits */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-6 shadow-sm mt-8">
        <div className="flex justify-between items-center mb-4 sm:mb-6">
          <h3 className="font-bold text-gray-800 text-base sm:text-lg">Safety & operating limits</h3>
        </div>
        <div className="space-y-3 sm:space-y-4">
          <div className="flex justify-between items-center text-xs sm:text-sm border-b border-gray-100 pb-3">
            <span className="text-gray-500 font-medium">Watering duration</span><span className="font-bold text-gray-800">Max. 60 seconds</span>
          </div>
          <div className="flex justify-between items-center text-xs sm:text-sm border-b border-gray-100 pb-3">
            <span className="text-gray-500 font-medium">Pump cooldown</span><span className="font-bold text-gray-800">5 minutes</span>
          </div>
          <div className="flex justify-between items-center text-xs sm:text-sm border-b border-gray-100 pb-3">
            <span className="text-gray-500 font-medium">Reservoir cutoff</span><span className="font-bold text-gray-800">Below 15%</span>
          </div>
          <div className="flex justify-between items-center text-xs sm:text-sm border-b border-gray-100 pb-3">
            <span className="text-gray-500 font-medium">Temperature range</span><span className="font-bold text-gray-800">24–28°C</span>
          </div>
          <div className="flex justify-between items-center text-xs sm:text-sm">
            <span className="text-gray-500 font-medium">Soil moisture target</span><span className="font-bold text-gray-800">40–65%</span>
          </div>
        </div>
      </div>
    </main>
  );
}