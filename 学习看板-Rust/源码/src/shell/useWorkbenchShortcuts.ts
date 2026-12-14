import { useEffect } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { isTauri } from '../lib/desktop';

export type SettingsViewValue = 'overview' | 'add' | 'manage' | null;

interface WorkbenchShortcutOptions {
  paletteOpen: boolean;
  settingsOpen: boolean;
  manualOpen: boolean;
  onboardingOpen: boolean;
  editingSession: boolean;
  endDialogOpen: boolean;
  idleDialogOpen: boolean;
  switchRequestOpen: boolean;
  toggleTimer: () => void;
  requestEnd: () => void;
  setPaletteOpen: Dispatch<SetStateAction<boolean>>;
  setSettingsView: Dispatch<SetStateAction<SettingsViewValue>>;
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    Boolean(
      target.closest(
        'input, textarea, select, button, a, [contenteditable="true"]',
      ),
    )
  );
}

export function useWorkbenchShortcuts({
  paletteOpen,
  settingsOpen,
  manualOpen,
  onboardingOpen,
  editingSession,
  endDialogOpen,
  idleDialogOpen,
  switchRequestOpen,
  toggleTimer,
  requestEnd,
  setPaletteOpen,
  setSettingsView,
}: WorkbenchShortcutOptions) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const modifierHotkey = event.ctrlKey && event.altKey;
      const otherModal = Boolean(document.querySelector('dialog[open]:not(.cmdk-layer)'));
      const allowNavigationKeys =
        !event.altKey &&
        !otherModal &&
        !onboardingOpen &&
        (paletteOpen ||
          !(
            event.target instanceof Element &&
            event.target.closest('input,textarea,select,[contenteditable="true"]')
          ));
      const overlayOpen =
        otherModal ||
        settingsOpen ||
        manualOpen ||
        paletteOpen ||
        endDialogOpen ||
        switchRequestOpen ||
        idleDialogOpen ||
        editingSession ||
        onboardingOpen;

      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k' &&
        allowNavigationKeys
      ) {
        event.preventDefault();
        setPaletteOpen((value) => !value);
        return;
      }

      if (
        (event.ctrlKey || event.metaKey) &&
        event.key === ',' &&
        allowNavigationKeys
      ) {
        event.preventDefault();
        setPaletteOpen(false);
        setSettingsView('overview');
        return;
      }

      if (event.key === 'Escape' && settingsOpen && !paletteOpen && !otherModal) {
        event.preventDefault();
        setSettingsView(null);
        return;
      }

      if (modifierHotkey && isTauri()) return;
      if (modifierHotkey && event.key.toLowerCase() === 's') {
        if (!isEditableTarget(event.target) && !overlayOpen) {
          event.preventDefault();
          toggleTimer();
        }
        return;
      }
      if (modifierHotkey && event.key.toLowerCase() === 'e') {
        if (!isEditableTarget(event.target) && !overlayOpen) {
          event.preventDefault();
          requestEnd();
        }
        return;
      }

      if (
        event.code === 'Space' &&
        !event.repeat &&
        !isEditableTarget(event.target) &&
        !overlayOpen
      ) {
        event.preventDefault();
        toggleTimer();
      }

      if (event.key === 'Escape' && !isEditableTarget(event.target) && !overlayOpen) {
        event.preventDefault();
        requestEnd();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    editingSession,
    endDialogOpen,
    idleDialogOpen,
    manualOpen,
    onboardingOpen,
    paletteOpen,
    requestEnd,
    setPaletteOpen,
    setSettingsView,
    settingsOpen,
    switchRequestOpen,
    toggleTimer,
  ]);
}
