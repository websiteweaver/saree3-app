import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Chip, Row } from './ui';
import { useI18n } from '@/providers/LanguageProvider';

type Props = {
  /** null = send it now. */
  value: Date | null;
  onChange: (value: Date | null) => void;
  /** Soonest the customer may book ahead (app_settings.schedule_min_minutes). */
  minMinutes?: number;
  /** How far ahead the calendar goes (app_settings.schedule_max_days). */
  maxDays?: number;
  /** Half-hour slots between these hours, Beirut time. */
  openHour?: number;
  closeHour?: number;
};

const SLOT_MINUTES = 30;

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * "Now" or "Later". Later is a day chip plus a half-hour slot — no calendar
 * widget, no extra library, and it works the same on Android, iPhone and web.
 */
export function SchedulePicker({
  value,
  onChange,
  minMinutes = 30,
  maxDays = 7,
  openHour = 7,
  closeHour = 23,
}: Props) {
  const { t, lang, row } = useI18n();
  const [later, setLater] = useState(!!value);
  const [day, setDay] = useState<Date>(value ?? new Date());

  const days = useMemo(() => {
    const out: Date[] = [];
    const start = new Date();
    for (let i = 0; i < Math.max(maxDays, 1); i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      out.push(d);
    }
    return out;
  }, [maxDays]);

  const slots = useMemo(() => {
    const earliest = new Date(Date.now() + minMinutes * 60_000);
    const out: Date[] = [];
    for (let h = openHour; h <= closeHour; h++) {
      for (let m = 0; m < 60; m += SLOT_MINUTES) {
        const s = new Date(day);
        s.setHours(h, m, 0, 0);
        if (s.getTime() >= earliest.getTime()) out.push(s);
      }
    }
    return out;
  }, [day, minMinutes, openHour, closeHour]);

  const dayLabel = (d: Date) => {
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    if (sameDay(d, today)) return t('schedule.today');
    if (sameDay(d, tomorrow)) return t('schedule.tomorrow');
    return d.toLocaleDateString(lang === 'ar' ? 'ar-LB' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  };

  const timeLabel = (d: Date) =>
    d.toLocaleTimeString(lang === 'ar' ? 'ar-LB' : 'en-GB', { hour: '2-digit', minute: '2-digit' });

  return (
    <View>
      <Row className={`${row} mb-3 gap-2`}>
        <Chip label={`⚡ ${t('schedule.now')}`} active={!later} onPress={() => { setLater(false); onChange(null); }} />
        <Chip label={`🕒 ${t('schedule.later')}`} active={later} onPress={() => setLater(true)} />
      </Row>

      {later ? (
        <View className="gap-3">
          <View>
            <Text className="mb-1.5 text-sm font-semibold text-navy-soft">{t('schedule.day')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 pe-2">
              {days.map((d) => (
                <Chip
                  key={d.toDateString()}
                  label={dayLabel(d)}
                  active={sameDay(d, day)}
                  onPress={() => {
                    setDay(d);
                    onChange(null);
                  }}
                />
              ))}
            </ScrollView>
          </View>

          <View>
            <Text className="mb-1.5 text-sm font-semibold text-navy-soft">{t('schedule.time')}</Text>
            {slots.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 pe-2">
                {slots.map((s) => (
                  <Chip
                    key={s.toISOString()}
                    label={timeLabel(s)}
                    active={!!value && value.getTime() === s.getTime()}
                    onPress={() => onChange(s)}
                  />
                ))}
              </ScrollView>
            ) : (
              <Text className="text-sm text-gray-500">{t('schedule.noSlots')}</Text>
            )}
          </View>

          <Text className="text-xs text-gray-500">
            {value ? t('schedule.chosen', { when: `${dayLabel(value)} · ${timeLabel(value)}` }) : t('schedule.pickTime')}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
