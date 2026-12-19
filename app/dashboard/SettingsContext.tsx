// app/dashboard/SettingsContext.tsx
'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { fetchUserSettingsAction, updateUserSettingsAction } from './settings/actions';

type ReadingStyle = 'Statistical' | 'Descriptive';

interface SettingsContextType {
  readingStyle: ReadingStyle;
  setReadingStyle: (style: ReadingStyle) => void;
  notTemp: boolean;
  setNotTemp: (val: boolean) => void;
  notSoil: boolean;
  setNotSoil: (val: boolean) => void;
  notRain: boolean;
  setNotRain: (val: boolean) => void;
  notTank: boolean;
  setNotTank: (val: boolean) => void;
  isLoaded: boolean;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [readingStyle, setReadingStyleState] = useState<ReadingStyle>('Statistical');
  const [notTemp, setNotTempState] = useState(true);
  const [notSoil, setNotSoilState] = useState(true);
  const [notRain, setNotRainState] = useState(true);
  const [notTank, setNotTankState] = useState(true);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadSettings() {
      const res = await fetchUserSettingsAction();
      if (!active) return;

      if ((res as any).unauthorized || res.error === 'Not authenticated') {
        window.location.href = '/';
        return;
      }

      if (res.success && res.settings) {
        setReadingStyleState((res.settings.readStyle as ReadingStyle) || 'Statistical');
        setNotTempState(res.settings.notTemp ?? true);
        setNotSoilState(res.settings.notSoil ?? true);
        setNotRainState(res.settings.notRain ?? true);
        setNotTankState(res.settings.notTank ?? true);
      }
      setIsLoaded(true);
    }
    loadSettings();
    return () => {
      active = false;
    };
  }, []);

  const setReadingStyle = async (style: ReadingStyle) => {
    setReadingStyleState(style);
    const res = await updateUserSettingsAction({ readStyle: style });
    if ((res as any).unauthorized || res.error === 'Not authenticated') {
      window.location.href = '/';
    }
  };

  const setNotTemp = async (val: boolean) => {
    setNotTempState(val);
    const res = await updateUserSettingsAction({ notTemp: val });
    if ((res as any).unauthorized || res.error === 'Not authenticated') {
      window.location.href = '/';
    }
  };

  const setNotSoil = async (val: boolean) => {
    setNotSoilState(val);
    const res = await updateUserSettingsAction({ notSoil: val });
    if ((res as any).unauthorized || res.error === 'Not authenticated') {
      window.location.href = '/';
    }
  };

  const setNotRain = async (val: boolean) => {
    setNotRainState(val);
    const res = await updateUserSettingsAction({ notRain: val });
    if ((res as any).unauthorized || res.error === 'Not authenticated') {
      window.location.href = '/';
    }
  };

  const setNotTank = async (val: boolean) => {
    setNotTankState(val);
    const res = await updateUserSettingsAction({ notTank: val });
    if ((res as any).unauthorized || res.error === 'Not authenticated') {
      window.location.href = '/';
    }
  };

  return (
    <SettingsContext.Provider
      value={{
        readingStyle,
        setReadingStyle,
        notTemp,
        setNotTemp,
        notSoil,
        setNotSoil,
        notRain,
        setNotRain,
        notTank,
        setNotTank,
        isLoaded,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (context === undefined) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
}

// --- DESCRIPTIVE FORMATTERS ---
export function getDescriptiveTemperature(temp: number): string {
  if (temp < 24) return 'Malamig-lamig';
  if (temp >= 24 && temp < 26) return 'Presko';
  if (temp >= 26 && temp <= 28) return 'Medyo mainit';
  return 'Mainit';
}

export function getDescriptiveSoilMoisture(soil: number): string {
  if (soil < 30) return 'Kulang sa tubig';
  if (soil >= 30 && soil <= 70) return 'Sapat ang tubig';
  return 'Sobra ang tubig';
}

export function getDescriptiveSunlight(hasSunlight: number): string {
  return hasSunlight > 0 ? 'Maaraw' : 'Makulimlim';
}

export function getDescriptiveWaterLevel(waterLevel: number): string {
  if (waterLevel < 40) return 'Lagyan na ng tubig';
  return 'Hindi pa kailangan lagyan';
}