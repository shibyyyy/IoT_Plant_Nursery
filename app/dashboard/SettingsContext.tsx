// app/dashboard/SettingsContext.tsx
'use client';

import React, { createContext, useContext, useState } from 'react';

type ReadingStyle = 'Statistical' | 'Descriptive';

interface SettingsContextType {
  readingStyle: ReadingStyle;
  setReadingStyle: (style: ReadingStyle) => void;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [readingStyle, setReadingStyle] = useState<ReadingStyle>('Statistical');

  return (
    <SettingsContext.Provider value={{ readingStyle, setReadingStyle }}>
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