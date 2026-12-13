import { ChevronDown, ChevronUp, Clock, Hourglass, Minus, Play, Plus, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  FIELD_FILL,
  Field,
  IconAction,
  NumberField,
  PropertyRow,
  Section,
} from '@/components/panel/panel-fields';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { previewAnimations } from '@/lib/animation/play';
import {
  type AnimationEffect,
  type AnimationSpec,
  type AnimationTrigger,
  defaultSpec,
  directionsOf,
  EFFECTS_BY_KIND,
  parseAnimations,
  serializeAnimations,
  specToStep,
} from '@/lib/animation/spec';
import type { EditOp } from '@/lib/inspector/use-editor';
import { format, useLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';

const TRIGGERS: AnimationTrigger[] = ['click', 'with', 'after'];

function write(specs: AnimationSpec[]): EditOp {
  return {
    kind: 'set-animate',
    value: specs.length ? serializeAnimations(specs.map(specToStep)) : null,
  };
}

export function AnimationSection({
  anchor,
  apply,
}: {
  anchor: HTMLElement;
  apply: (ops: EditOp[]) => void;
}) {
  const t = useLocale().inspector;
  const specs = parseAnimations(anchor.getAttribute('data-animate'));
  const [playing, setPlaying] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    void anchor;
    return () => stopRef.current?.();
  }, [anchor]);

  const save = (next: AnimationSpec[]) => apply([write(next)]);
  const update = (i: number, patch: Partial<AnimationSpec>) =>
    save(specs.map((spec, j) => (j === i ? { ...spec, ...patch } : spec)));
  const add = () => save([...specs, { ...defaultSpec(specs.length ? 'pulse' : 'fade') }]);

  const preview = () => {
    if (stopRef.current) {
      stopRef.current();
      return;
    }
    const root = anchor.closest<HTMLElement>('[data-osd-current-page]') ?? anchor.parentElement;
    if (!root || specs.length === 0) return;
    setPlaying(true);
    stopRef.current = previewAnimations(root, anchor, specs, () => {
      stopRef.current = null;
      setPlaying(false);
    });
  };

  if (specs.length === 0) return <Section title={t.animationSection} onAdd={add} />;

  return (
    <Section
      title={t.animationSection}
      action={
        <>
          <IconAction
            label={t.animationPreview}
            icon={playing ? Square : Play}
            pressed={playing}
            onClick={preview}
          />
          <IconAction label={t.animationAdd} icon={Plus} onClick={add} />
        </>
      }
    >
      <ol className="flex flex-col gap-2">
        {specs.map((spec, i) => (
          <AnimationCard
            // biome-ignore lint/suspicious/noArrayIndexKey: animations have no identity besides their position.
            key={i}
            spec={spec}
            index={i}
            count={specs.length}
            onChange={(patch) => update(i, patch)}
            onEffect={(effect) =>
              update(i, {
                ...defaultSpec(effect),
                trigger: spec.trigger,
                delay: spec.delay,
                order: spec.order,
              })
            }
            onMove={(to) => {
              const next = [...specs];
              const [moved] = next.splice(i, 1);
              next.splice(to, 0, moved);
              save(next);
            }}
            onRemove={() => save(specs.filter((_, j) => j !== i))}
          />
        ))}
      </ol>
    </Section>
  );
}

function AnimationCard({
  spec,
  index,
  count,
  onChange,
  onEffect,
  onMove,
  onRemove,
}: {
  spec: AnimationSpec;
  index: number;
  count: number;
  onChange: (patch: Partial<AnimationSpec>) => void;
  onEffect: (effect: AnimationEffect) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const t = useLocale().inspector;
  const name = t.animationEffects[spec.effect];
  const directions = directionsOf(spec.effect);
  return (
    <li
      data-animation-card
      className="flex flex-col gap-2 rounded-[6px] border border-hairline p-2"
    >
      <div className="flex min-w-0 items-center gap-1">
        <span className="nums w-4 shrink-0 text-center text-[10.5px] text-muted-foreground">
          {index + 1}
        </span>
        <EffectSelect value={spec.effect} onChange={onEffect} />
        {count > 1 && (
          <>
            <IconAction
              label={format(t.animationEarlier, { name })}
              icon={ChevronUp}
              disabled={index === 0}
              onClick={() => onMove(index - 1)}
            />
            <IconAction
              label={format(t.animationLater, { name })}
              icon={ChevronDown}
              disabled={index === count - 1}
              onClick={() => onMove(index + 1)}
            />
          </>
        )}
        <IconAction label={format(t.animationRemove, { name })} icon={Minus} onClick={onRemove} />
      </div>
      <Field label={t.animationStart}>
        <LabeledSelect
          label={t.animationStart}
          value={spec.trigger}
          options={TRIGGERS.map((trigger) => [trigger, t.animationTriggers[trigger]])}
          onChange={(trigger) => onChange({ trigger: trigger as AnimationTrigger })}
        />
      </Field>
      {directions.length > 0 && (
        <Field label={t.animationDirection}>
          <LabeledSelect
            label={t.animationDirection}
            value={spec.direction ?? directions[0]}
            options={directions.map((d) => [d, t.animationDirections[d]])}
            onChange={(direction) =>
              onChange({ direction: direction as AnimationSpec['direction'] })
            }
          />
        </Field>
      )}
      <PropertyRow>
        <NumberField
          icon={Clock}
          label={t.animationDuration}
          value={spec.duration}
          min={1}
          max={60000}
          step={50}
          onChange={(n) => onChange({ duration: Math.max(1, Math.round(n)) })}
        />
        <NumberField
          icon={Hourglass}
          label={t.animationDelay}
          value={spec.delay}
          min={0}
          max={60000}
          step={50}
          onChange={(n) => onChange({ delay: Math.max(0, Math.round(n)) })}
        />
      </PropertyRow>
      {spec.effect === 'move' && (
        <PropertyRow>
          <NumberField
            prefix="X"
            label={t.animationX}
            value={spec.x}
            onChange={(n) => onChange({ x: Math.round(n) })}
          />
          <NumberField
            prefix="Y"
            label={t.animationY}
            value={spec.y}
            onChange={(n) => onChange({ y: Math.round(n) })}
          />
        </PropertyRow>
      )}
      {spec.kind === 'emphasis' && (
        <PropertyRow>
          <NumberField
            prefix="×"
            label={t.animationRepeat}
            value={spec.repeat}
            min={1}
            max={20}
            onChange={(n) => onChange({ repeat: Math.min(20, Math.max(1, Math.round(n))) })}
          />
          {spec.effect === 'grow' && (
            <NumberField
              prefix="%"
              label={t.animationScale}
              value={Math.round(spec.scale * 100)}
              min={5}
              max={2000}
              onChange={(n) => onChange({ scale: Math.max(5, Math.round(n)) / 100 })}
            />
          )}
        </PropertyRow>
      )}
    </li>
  );
}

function EffectSelect({
  value,
  onChange,
}: {
  value: AnimationEffect;
  onChange: (effect: AnimationEffect) => void;
}) {
  const t = useLocale().inspector;
  return (
    <Select
      items={t.animationEffects}
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as AnimationEffect);
      }}
    >
      <SelectTrigger
        size="sm"
        className={cn('min-w-0 flex-1 text-xs', FIELD_FILL)}
        aria-label={t.animationEffect}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {EFFECTS_BY_KIND.map(({ kind, effects }) => (
          <SelectGroup key={kind}>
            <SelectLabel>{t.animationKinds[kind]}</SelectLabel>
            {effects.map((effect) => (
              <SelectItem key={effect} value={effect} className="text-xs">
                {t.animationEffects[effect]}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

function LabeledSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={Object.fromEntries(options)}
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as string);
      }}
    >
      <SelectTrigger
        size="sm"
        className={cn('w-full min-w-0 text-xs', FIELD_FILL)}
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map(([option, text]) => (
            <SelectItem key={option} value={option} className="text-xs">
              {text}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
