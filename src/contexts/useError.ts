import { createContext, useContext } from 'react';

export interface ErrorContextType {
  showError: (message: string) => void;
}

export const ErrorContext = createContext<ErrorContextType | undefined>(undefined);

export function useError() {
  const context = useContext(ErrorContext);
  if (context === undefined) {
    throw new Error('useError must be used within an ErrorProvider');
  }
  return context;
}
