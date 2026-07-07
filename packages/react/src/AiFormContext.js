import { createContext, useContext } from 'react';

// Lets <AiField> components register themselves with an ancestor <AiForm>
// so the form's autofill() can see every field's name + spec and push
// values back down, without every field needing an explicit controlled
// value/onChange wired up by the app.
export const AiFormContext = createContext(null);

export function useAiFormContext() {
  return useContext(AiFormContext);
}
