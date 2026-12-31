-- Turn the Core contributors overview widget on for Hypha Energy and Hypha
-- Platform. Other spaces stay off: `core-contributors` is an opt-in
-- overview section (not in the default visible set).
--
-- Placement: after the stats cards (Members, Quests, Signals, Agreements).
-- If a saved order never listed `stats`, insert after `mission`, then
-- `people`, otherwise at the start of the main column.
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
  order_arr jsonb;
  hidden_arr jsonb;
  hidden_mobile_arr jsonb;
  unset boolean;
  listed boolean;
  insert_sort numeric;
  anchor text;
  anchor_pos numeric;
  default_order jsonb := '["people","mission","stats","core-contributors","quests","top-signals","ask","upcoming-calls","liquid-treasury","around","needs","signals","quarter","activity","governance","ecosystem","treasury","token-holdings"]'::jsonb;
  default_hidden jsonb := '["around","needs","signals","quarter","activity","governance","ecosystem","treasury","token-holdings"]'::jsonb;
  default_rail jsonb := '["upcoming-calls","liquid-treasury"]'::jsonb;
BEGIN
  FOR rec IN
    SELECT id, screen_layout
    FROM spaces
    WHERE slug IN ('hypha-energy', 'hypha-platform')
  LOOP
    overview := rec.screen_layout -> 'overview';
    unset :=
      overview IS NULL
      OR overview = 'null'::jsonb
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

    IF unset THEN
      next_overview := jsonb_build_object(
        'order', default_order,
        'hidden', default_hidden,
        'rail', default_rail,
        'hiddenMobile', '[]'::jsonb
      );
    ELSE
      IF jsonb_typeof(overview -> 'order') = 'array'
         AND jsonb_array_length(overview -> 'order') > 0 THEN
        order_arr := overview -> 'order';
      ELSE
        order_arr := default_order;
      END IF;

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

      next_overview := overview;
      next_overview := jsonb_set(next_overview, '{order}', order_arr);

      IF jsonb_typeof(overview -> 'hidden') = 'array' THEN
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

    UPDATE spaces
    SET screen_layout = jsonb_set(
      COALESCE(rec.screen_layout, '{}'::jsonb),
      '{overview}',
      next_overview
    )
    WHERE id = rec.id
      AND screen_layout IS DISTINCT FROM jsonb_set(
        COALESCE(rec.screen_layout, '{}'::jsonb),
        '{overview}',
        next_overview
      );
  END LOOP;
END $$;
