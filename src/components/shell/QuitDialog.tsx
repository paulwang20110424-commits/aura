import { AuraDialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface QuitDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmQuit: () => void;
}

export function QuitDialog({ open, onOpenChange, onConfirmQuit }: QuitDialogProps) {
  return (
    <AuraDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Quit AURA?"
      description="Global shortcuts, the floating orb, and background tray access will stop until you launch AURA again."
    >
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          variant="destructive"
          onClick={() => {
            onOpenChange(false);
            onConfirmQuit();
          }}
        >
          Quit AURA
        </Button>
      </div>
    </AuraDialog>
  );
}
