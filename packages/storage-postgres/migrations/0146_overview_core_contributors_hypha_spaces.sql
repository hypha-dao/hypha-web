-- Turn the Core contributors overview widget on for Hypha Energy and Hypha
-- Platform. Other spaces stay off: `core-contributors` is an opt-in
-- overview section (not in the default visible set).
--
-- Placement: after the stats cards (Members, Quests, Signals, Agreements).
-- If a saved order never listed `stats`, insert after `mission`, then
-- `people`, otherwise at the start of the main column.
--
-- A saved overview whose `order` is missing, empty, or has no known keys
-- writes the default order and merges the existing-space opt-in widgets
-- (mission, stats, upcoming-calls, quests, top-signals, liquid-treasury)
-- into `overview.hidden`, minus `core-contributors`. Existing hidden
-- entries are kept; `hidden` is created when it was absent.
--
-- A previously blank `screen_layout` also writes hiddenMobile
-- ["context","memory"] and showBannerMobile false, matching
-- isBlankSpaceScreenLayout + LEGACY_DEFAULT_HIDDEN_MOBILE_SCREENS.
-- Non-blank layouts only change `overview`.
--
-- Idempotent: a layout that already shows the widget is left alone.
-- Empty databases (CI) match 0 rows. Never updates any other slug.
-- Hand-authored (repo convention; drizzle-kit generate/migrate/push are
-- not used for authoring).
--
-- Rollback: hide the widget again on those two slugs only:
--   UPDATE spaces
--   SET screen_layout = jsonb_set(
--     screen_layout,
--     '{overview,hidden}',
--     COALESCE(screen_layout #> '{overview,hidden}', '[]'::jsonb) ||
--       '["core-contributors"]'::jsonb
--   )
--   WHERE slug IN ('hypha-energy', 'hypha-platform')
--     AND NOT COALESCE(screen_layout #> '{overview,hidden}', '[]'::jsonb)
--       @> '["core-contributors"]'::jsonb;

DO $$
DECLARE
  rec record;
  overview jsonb;
  next_overview jsonb;
  next_layout jsonb;
  order_arr jsonb;
  hidden_arr jsonb;
  hidden_mobile_arr jsonb;
  existing_hidden jsonb;
  unset boolean;
  blank boolean;
  has_valid_order boolean;
  listed boolean;
  insert_sort numeric;
  anchor text;
  anchor_pos numeric;
  json_null jsonb := 'null'::jsonb;
  known_keys text[] := ARRAY[
    'people',
    'around',
    'ask',
    'needs',
    'signals',
    'quarter',
    'activity',
    'governance',
    'ecosystem',
    'treasury',
    'token-holdings',
    'mission',
    'stats',
    'upcoming-calls',
    'quests',
    'top-signals',
    'liquid-treasury',
    'core-contributors'
  ];
  default_order jsonb := '["people","mission","stats","core-contributors","quests","top-signals","ask","upcoming-calls","liquid-treasury","around","needs","signals","quarter","activity","governance","ecosystem","treasury","token-holdings"]'::jsonb;
  default_hidden jsonb := '["around","needs","signals","quarter","activity","governance","ecosystem","treasury","token-holdings"]'::jsonb;
  default_rail jsonb := '["upcoming-calls","liquid-treasury"]'::jsonb;
  opt_in_hidden jsonb := '["mission","stats","upcoming-calls","quests","top-signals","liquid-treasury"]'::jsonb;
  legacy_hidden_mobile jsonb := '["context","memory"]'::jsonb;
BEGIN
  FOR rec IN
    SELECT id, screen_layout
    FROM spaces
    WHERE slug IN ('hypha-energy', 'hypha-platform')
  LOOP
    overview := rec.screen_layout -> 'overview';
    unset :=
      overview IS NULL
      OR overview = json_null
      OR (
        (overview -> 'order') IS NULL
        AND (overview -> 'hidden') IS NULL
        AND (overview -> 'rail') IS NULL
        AND (overview -> 'hiddenMobile') IS NULL
        AND (
          (overview -> 'labels') IS NULL
          OR overview -> 'labels' = '{}'::jsonb
        )
      );
    blank :=
      rec.screen_layout IS NULL
      OR rec.screen_layout = '{}'::jsonb
      OR (
        COALESCE(rec.screen_layout -> 'order', json_null) = json_null
        AND COALESCE(rec.screen_layout -> 'hidden', json_null) = json_null
        AND COALESCE(rec.screen_layout -> 'hiddenMobile', json_null) = json_null
        AND COALESCE(rec.screen_layout -> 'showBanner', json_null) = json_null
        AND COALESCE(rec.screen_layout -> 'showBannerMobile', json_null) = json_null
        AND COALESCE(rec.screen_layout -> 'overview', json_null) = json_null
        AND COALESCE(rec.screen_layout -> 'labels', json_null) = json_null
        AND COALESCE(rec.screen_layout -> 'noun', json_null) = json_null
      );

    IF unset THEN
      next_overview := jsonb_build_object(
        'order', default_order,
        'hidden', default_hidden,
        'rail', default_rail,
        'hiddenMobile', '[]'::jsonb
      );
    ELSE
      has_valid_order :=
        jsonb_typeof(overview -> 'order') = 'array'
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(overview -> 'order') AS t(value)
          WHERE t.value = ANY (known_keys)
        );

      IF NOT has_valid_order THEN
        order_arr := default_order;
        existing_hidden := CASE
          WHEN jsonb_typeof(overview -> 'hidden') = 'array' THEN overview -> 'hidden'
          ELSE '[]'::jsonb
        END;
        SELECT COALESCE(jsonb_agg(to_jsonb(u.value) ORDER BY u.ord), '[]'::jsonb)
        INTO hidden_arr
        FROM (
          SELECT s.value, MIN(s.ord) AS ord
          FROM (
            SELECT t.value, t.ordinality AS ord
            FROM jsonb_array_elements_text(existing_hidden)
              WITH ORDINALITY AS t(value, ordinality)
            WHERE t.value <> 'core-contributors'
            UNION ALL
            SELECT t.value, 1000 + t.ordinality
            FROM jsonb_array_elements_text(opt_in_hidden)
              WITH ORDINALITY AS t(value, ordinality)
            WHERE NOT EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(existing_hidden) AS e(value)
              WHERE e.value = t.value
            )
          ) AS s
          GROUP BY s.value
        ) AS u;
      ELSE
        order_arr := overview -> 'order';
        listed := EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(order_arr) AS t(value)
          WHERE t.value = 'core-contributors'
        );

        IF NOT listed THEN
          insert_sort := 0.5;
          FOREACH anchor IN ARRAY ARRAY['stats', 'mission', 'people'] LOOP
            SELECT t.ordinality
            INTO anchor_pos
            FROM jsonb_array_elements_text(order_arr)
              WITH ORDINALITY AS t(value, ordinality)
            WHERE t.value = anchor
            LIMIT 1;
            IF FOUND THEN
              insert_sort := anchor_pos + 0.5;
              EXIT;
            END IF;
          END LOOP;

          SELECT COALESCE(jsonb_agg(to_jsonb(s.value) ORDER BY s.sort), '[]'::jsonb)
          INTO order_arr
          FROM (
            SELECT t.value, t.ordinality::numeric AS sort
            FROM jsonb_array_elements_text(order_arr)
              WITH ORDINALITY AS t(value, ordinality)
            UNION ALL
            SELECT 'core-contributors', insert_sort
          ) AS s;
        END IF;
      END IF;

      next_overview := overview;
      next_overview := jsonb_set(next_overview, '{order}', order_arr);

      IF NOT has_valid_order THEN
        next_overview := jsonb_set(
          next_overview,
          '{hidden}',
          COALESCE(hidden_arr, '[]'::jsonb)
        );
      ELSIF jsonb_typeof(overview -> 'hidden') = 'array' THEN
        SELECT COALESCE(
          jsonb_agg(to_jsonb(t.value)),
          '[]'::jsonb
        )
        INTO hidden_arr
        FROM jsonb_array_elements_text(overview -> 'hidden') AS t(value)
        WHERE t.value <> 'core-contributors';
        next_overview := jsonb_set(
          next_overview,
          '{hidden}',
          COALESCE(hidden_arr, '[]'::jsonb)
        );
      END IF;

      IF jsonb_typeof(overview -> 'hiddenMobile') = 'array' THEN
        SELECT COALESCE(
          jsonb_agg(to_jsonb(t.value)),
          '[]'::jsonb
        )
        INTO hidden_mobile_arr
        FROM jsonb_array_elements_text(overview -> 'hiddenMobile') AS t(value)
        WHERE t.value <> 'core-contributors';
        next_overview := jsonb_set(
          next_overview,
          '{hiddenMobile}',
          COALESCE(hidden_mobile_arr, '[]'::jsonb)
        );
      END IF;
    END IF;

    IF blank THEN
      next_layout := jsonb_build_object(
        'overview', next_overview,
        'hiddenMobile', legacy_hidden_mobile,
        'showBannerMobile', to_jsonb(false)
      );
    ELSE
      next_layout := jsonb_set(
        COALESCE(rec.screen_layout, '{}'::jsonb),
        '{overview}',
        next_overview
      );
    END IF;

    UPDATE spaces
    SET screen_layout = next_layout
    WHERE id = rec.id
      AND screen_layout IS DISTINCT FROM next_layout;
  END LOOP;
END $$;
