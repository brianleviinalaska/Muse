UPDATE settings SET value = replace(replace(replace(replace(replace(replace(value, '#a3e635', '#7d9b57'), '#22d3ee', '#7aa5b8'), '#fb923c', '#b07d4f'), '#a78bfa', '#8a7f9e'), '#f59e0b', '#b98a3e'), '#e11d48', '#7a5230') WHERE key = 'theme';
--> statement-breakpoint
UPDATE categories SET color = '#527a52' WHERE lower(color) = '#f472b6';
