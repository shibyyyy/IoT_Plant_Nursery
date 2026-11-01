// app/dashboard/settings/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { useSettings } from '../SettingsContext'; // <-- Import the context

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<'Notifications' | 'Display'>('Display');

  // --- NOTIFICATIONS STATE ---
  const [allNotifications, setAllNotifications] = useState(true);
  const [tempAlert, setTempAlert] = useState(true);
  const [soilAlert, setSoilAlert] = useState(true);
  const [rainAlert, setRainAlert] = useState(true);
  const [waterAlert, setWaterAlert] = useState(true);

  // --- GRAB DISPLAY STATE FROM CONTEXT ---
  const { readingStyle, setReadingStyle } = useSettings();

  const handleMasterToggle = () => {
    const newState = !allNotifications;
    setAllNotifications(newState);
    setTempAlert(newState);
    setSoilAlert(newState);
    setRainAlert(newState);
    setWaterAlert(newState);
  };

  useEffect(() => {
    if (tempAlert && soilAlert && rainAlert && waterAlert) {
      setAllNotifications(true);
    } else {
      setAllNotifications(false);
    }
  }, [tempAlert, soilAlert, rainAlert, waterAlert]);

  const ToggleSwitch = ({ checked, onChange }: { checked: boolean, onChange: () => void }) => (
    <button type="button" onClick={onChange} className={`w-14 h-7 rounded-full transition-colors flex items-center px-1 focus:outline-none ${checked ? 'bg-[#22c55e]' : 'bg-gray-200'}`}>
      <div className={`w-5 h-5 bg-white rounded-full shadow-sm transform transition-transform ${checked ? 'translate-x-7' : 'translate-x-0'}`} />
    </button>
  );

  return (
    <main className="p-8 space-y-8 flex-1">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Settings</h1>
        <p className="text-sm text-gray-500 mt-1">Keep it simple, choose your alerts and how readings are shown</p>
      </div>

      <div className="flex items-center space-x-3">
        <button onClick={() => setActiveTab('Notifications')} className={`px-6 py-2.5 rounded-lg text-sm font-semibold transition-colors ${activeTab === 'Notifications' ? 'bg-[#1da055] text-white shadow-sm' : 'bg-gray-200 text-gray-600 hover:bg-gray-300'}`}>Notifications</button>
        <button onClick={() => setActiveTab('Display')} className={`px-6 py-2.5 rounded-lg text-sm font-semibold transition-colors ${activeTab === 'Display' ? 'bg-[#1da055] text-white shadow-sm' : 'bg-gray-200 text-gray-600 hover:bg-gray-300'}`}>Display</button>
      </div>

      {/* Changed max-w-4xl to w-full so it spans nicely across the screen */}
      <div className="bg-[#faf9fb] border border-gray-100 rounded-2xl p-8 shadow-md w-full">
        {activeTab === 'Notifications' && (
          <div>
            <div className="mb-8"><h2 className="text-[#1da055] text-xl font-bold">Notifications</h2><p className="text-xs text-gray-400 mt-1 font-medium">Turn alerts on or off</p></div>
            <div className="space-y-4">
              <div className="flex items-center justify-between py-3">
                <div><div className="text-[#1da055] font-semibold text-lg">All notifications</div><div className="text-xs text-gray-400 mt-0.5">Master switch</div></div>
                <ToggleSwitch checked={allNotifications} onChange={handleMasterToggle} />
              </div>
              <hr className="border-purple-100/50" />
              <div className="flex items-center justify-between py-3"><div className="text-[#1da055] font-semibold text-lg">Temperature</div><ToggleSwitch checked={tempAlert} onChange={() => setTempAlert(!tempAlert)} /></div>
              <hr className="border-purple-100/50" />
              <div className="flex items-center justify-between py-3"><div className="text-[#1da055] font-semibold text-lg">Soil moisture</div><ToggleSwitch checked={soilAlert} onChange={() => setSoilAlert(!soilAlert)} /></div>
              <hr className="border-purple-100/50" />
              <div className="flex items-center justify-between py-3"><div className="text-[#1da055] font-semibold text-lg">Rain level</div><ToggleSwitch checked={rainAlert} onChange={() => setRainAlert(!rainAlert)} /></div>
              <hr className="border-purple-100/50" />
              <div className="flex items-center justify-between py-3"><div className="text-[#1da055] font-semibold text-lg">Water tank</div><ToggleSwitch checked={waterAlert} onChange={() => setWaterAlert(!waterAlert)} /></div>
            </div>
          </div>
        )}

        {activeTab === 'Display' && (
          <div>
            <div className="mb-6"><h2 className="text-[#1da055] text-xl font-bold">Reading style</h2><p className="text-xs text-gray-500 mt-1 font-medium">Choose how values appear on the Overview cards.</p></div>

            <div className="flex items-center space-x-2 mb-8">
              <button onClick={() => setReadingStyle('Statistical')} className={`px-5 py-2 rounded-lg text-sm font-semibold transition-colors ${readingStyle === 'Statistical' ? 'bg-[#1da055] text-white shadow-sm' : 'bg-gray-200 text-gray-600 hover:bg-gray-300'}`}>Statistical</button>
              <button onClick={() => setReadingStyle('Descriptive')} className={`px-5 py-2 rounded-lg text-sm font-semibold transition-colors ${readingStyle === 'Descriptive' ? 'bg-[#1da055] text-white shadow-sm' : 'bg-gray-200 text-gray-600 hover:bg-gray-300'}`}>Descriptive</button>
            </div>

            {/* Adjusted grid to span across the screen responsively */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#b92b27] text-white p-5 rounded-xl shadow-md flex flex-col justify-between h-32">
                <div className="flex justify-between items-start"><span className="text-xs font-medium uppercase opacity-90">Temperature</span></div>
                <span className="text-3xl font-extrabold tracking-tight">{readingStyle === 'Statistical' ? '24 C' : 'Maaraw'}</span>
              </div>
              <div className="bg-[#d9822b] text-white p-5 rounded-xl shadow-md flex flex-col justify-between h-32">
                <div className="flex justify-between items-start"><span className="text-xs font-medium uppercase opacity-90">Soil Moisture</span></div>
                <span className="text-3xl font-extrabold tracking-tight">{readingStyle === 'Statistical' ? 'Basa%' : 'Basa'}</span>
              </div>
              <div className="bg-[#3b4cb8] text-white p-5 rounded-xl shadow-md flex flex-col justify-between h-32">
                <div className="flex justify-between items-start"><span className="text-xs font-medium uppercase opacity-90">Rain Level</span></div>
                <span className="text-3xl font-extrabold tracking-tight">{readingStyle === 'Statistical' ? 'Maaraw' : 'Walang ulan'}</span>
              </div>
              <div className="bg-[#788475] text-white p-5 rounded-xl shadow-md flex flex-col justify-between h-32">
                <div className="flex justify-between items-start"><span className="text-xs font-medium uppercase opacity-90">Water Tank</span></div>
                <span className="text-3xl font-extrabold tracking-tight">{readingStyle === 'Statistical' ? '50%' : 'Kalahati'}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}