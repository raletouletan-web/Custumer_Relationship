import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Prospect, NewProspect, ActivityLogEntry, ActivityType } from './types';

// Fonction pour extraire la valeur numérique d'une offre (texte libre)
export const getOfferValue = (offre: string | undefined): number => {
  if (!offre) return 0;
  const cleaned = offre.toLowerCase().replace(/\s/g, '');

  // Cas spécial : multiplications type "3x350" => 1050
  const multiMatch = cleaned.match(/(\d+)\s*x\s*(\d+)/);
  if (multiMatch) {
    return parseInt(multiMatch[1]) * parseInt(multiMatch[2]);
  }

  // Sinon, prendre le premier nombre rencontré
  const numMatch = cleaned.match(/\d+([.,]\d+)?/);
  if (numMatch) {
    return parseFloat(numMatch[0].replace(',', '.')) || 0;
  }

  return 0;
};

interface CRMState {
  prospects: Prospect[];
  activityLog: ActivityLogEntry[];
  addProspect: (prospect: NewProspect) => void;
  updateProspect: (id: string, updates: Partial<Prospect>) => void;
  deleteProspect: (id: string) => void;
  clearAllProspects: () => void;
  clearActivityLog: () => void;
  incrementAppels: (
    id: string,
    details?: {
      resumeAppel?: string;
      objections?: string;
      contactDate?: string | null;
      calledAt?: string;
    }
  ) => void;
  getProspectsToRemind: () => Prospect[];
  getActivitiesOfDay: (dateISO?: string) => ActivityLogEntry[];
  getStats: () => {
    totalLeads: number;
    totalAppels: number;
    totalClosings: number;
    caTotal: number;
    tauxClosing: number;
    caParLead: number;
    appelsParClosing: number;
  };
}

const buildActivity = (
  type: ActivityType,
  prospect: Pick<Prospect, 'id' | 'nom' | 'prenom' | 'telephone' | 'email'>,
  description: string,
  timestamp?: string
): ActivityLogEntry => ({
  id: Math.random().toString(36).substring(2, 15),
  type,
  timestamp: timestamp || new Date().toISOString(),
  prospectId: prospect.id,
  nom: prospect.nom,
  prenom: prospect.prenom,
  telephone: prospect.telephone,
  email: prospect.email,
  description,
});

const describeUpdates = (previous: Prospect, updates: Partial<Prospect>): string => {
  const labels: Record<string, string> = {
    nom: 'Nom',
    prenom: 'Prénom',
    telephone: 'Téléphone',
    email: 'Email',
    situationPro: 'Situation pro',
    metierActuel: 'Métier',
    diplomeVise: 'Diplôme visé',
    financement: 'Financement',
    urgence: 'Urgence',
    statut: 'Statut',
    dernierContact: 'Dernier contact',
    prochainRappel: 'Prochain rappel',
    prochainRappelHeure: 'Heure rappel',
    resumeAppel: 'Résumé appel',
    objections: 'Objections',
    offreProposee: 'Offre',
    statutPaiement: 'Paiement',
  };

  const changedFields: string[] = [];

  Object.entries(updates).forEach(([key, value]) => {
    if (key === 'callHistory' || key === 'updatedAt' || key === 'caGenere') return;
    const prevValue = (previous as any)[key];
    if (JSON.stringify(prevValue) !== JSON.stringify(value)) {
      const label = labels[key] || key;
      changedFields.push(label);
    }
  });

  if (changedFields.length === 0) return 'Modification de la fiche';
  return `Modification : ${changedFields.join(', ')}`;
};

const generateId = () => Math.random().toString(36).substring(2, 15);
const getTodayDate = () => new Date().toISOString().split('T')[0];

const buildCallTimestamp = (contactDate?: string | null, calledAt?: string) => {
  if (calledAt) return calledAt;

  const now = new Date();
  if (!contactDate) return now.toISOString();

  const [year, month, day] = contactDate.split('-').map(Number);
  if (!year || !month || !day) return now.toISOString();

  const mergedDate = new Date(year, month - 1, day, now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
  return mergedDate.toISOString();
};

export const useCRMStore = create<CRMState>()(
  persist(
    (set, get) => ({
      prospects: [],
      activityLog: [],

      addProspect: (prospect) => {
        const now = new Date().toISOString();
        const newProspect: Prospect = {
          ...prospect,
          id: generateId(),
          nbAppels: 0,
          callHistory: [],
          caGenere: prospect.statutPaiement === 'Payé' ? getOfferValue(prospect.offreProposee) : 0,
          createdAt: now,
          updatedAt: now,
        };
        set((state) => ({
          prospects: [...state.prospects, newProspect],
          activityLog: [
            buildActivity('create', newProspect, 'Création de la fiche prospect', now),
            ...state.activityLog,
          ],
        }));
      },

       updateProspect: (id, updates) => {
        const now = new Date().toISOString();
        set((state) => {
          const previous = state.prospects.find((p) => p.id === id);
          const description = previous ? describeUpdates(previous, updates) : 'Modification de la fiche';

          const updatedProspects = state.prospects.map((p) => {
            if (p.id !== id) return p;

            const nextOffre = updates.offreProposee ?? p.offreProposee;
            const nextStatutPaiement = updates.statutPaiement ?? p.statutPaiement;

            return {
              ...p,
              ...updates,
              callHistory: updates.callHistory ?? p.callHistory ?? [],
              updatedAt: now,
              caGenere: nextStatutPaiement === 'Payé' ? getOfferValue(nextOffre) : 0,
            };
          });

          const updatedTarget = updatedProspects.find((p) => p.id === id);
          const newActivities = updatedTarget
            ? [buildActivity('update', updatedTarget, description, now), ...state.activityLog]
            : state.activityLog;

          return {
            prospects: updatedProspects,
            activityLog: newActivities,
          };
        });
      },

      deleteProspect: (id) => {
        const now = new Date().toISOString();
        set((state) => {
          const target = state.prospects.find((p) => p.id === id);
          const newActivities = target
            ? [buildActivity('delete', target, 'Suppression de la fiche prospect', now), ...state.activityLog]
            : state.activityLog;

          return {
            prospects: state.prospects.filter((p) => p.id !== id),
            activityLog: newActivities,
          };
        });
      },

      clearAllProspects: () => {
        set({ prospects: [], activityLog: [] });
      },

      clearActivityLog: () => {
        set({ activityLog: [] });
      },

      incrementAppels: (id, details) => {
        const now = new Date().toISOString();
        const contactDate = details?.contactDate || getTodayDate();
        const callTimestamp = buildCallTimestamp(details?.contactDate, details?.calledAt);

        set((state) => {
          const updatedProspects = state.prospects.map((p) =>
            p.id === id
              ? {
                  ...p,
                  nbAppels: p.nbAppels + 1,
                  dernierContact: contactDate,
                  callHistory: [
                    ...(p.callHistory || []),
                    {
                      id: generateId(),
                      calledAt: callTimestamp,
                      resumeAppel: details?.resumeAppel?.trim() || '',
                      objections: details?.objections?.trim() || '',
                    },
                  ],
                  updatedAt: now,
                }
              : p
          );

          const target = updatedProspects.find((p) => p.id === id);
          const description = details?.resumeAppel?.trim()
            ? `Appel enregistré : ${details.resumeAppel.trim()}`
            : 'Appel enregistré';

          const newActivities = target
            ? [buildActivity('call', target, description, callTimestamp), ...state.activityLog]
            : state.activityLog;

          return {
            prospects: updatedProspects,
            activityLog: newActivities,
          };
        });
      },

      getProspectsToRemind: () => {
        const today = new Date().toISOString().split('T')[0];
        return get().prospects.filter(
          (p) => p.prochainRappel === today && p.statut !== 'Closé' && p.statut !== 'Perdu'
        );
      },

      getActivitiesOfDay: (dateISO?: string) => {
        const day = dateISO || getTodayDate();
        return get().activityLog.filter((a) => a.timestamp.split('T')[0] === day);
      },

      getStats: () => {
        const prospects = get().prospects;
        const totalLeads = prospects.length;
        const totalAppels = prospects.reduce((sum, p) => sum + p.nbAppels, 0);
        const totalClosings = prospects.filter((p) => p.statut === 'Closé').length;
         const caTotal = prospects
          .filter((p) => p.statutPaiement === 'Payé')
          .reduce((sum, p) => sum + getOfferValue(p.offreProposee), 0);
        
        const tauxClosing = totalLeads > 0 ? (totalClosings / totalLeads) * 100 : 0;
        const caParLead = totalLeads > 0 ? caTotal / totalLeads : 0;
        const appelsParClosing = totalClosings > 0 ? totalAppels / totalClosings : 0;

        return {
          totalLeads,
          totalAppels,
          totalClosings,
          caTotal,
          tauxClosing,
          caParLead,
          appelsParClosing,
        };
      },
    }),
    {
      name: 'crm-prospecting-storage',
    }
  )
);
