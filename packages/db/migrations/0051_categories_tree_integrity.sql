-- =====================================================================
-- 0051_categories_tree_integrity.sql — WP-B19 (hallazgo de la revisión cruzada
-- de #94; ADR-026)
--
-- EL ÁRBOL DE CATEGORÍAS NO TENÍA GARANTÍA EN LA BASE. Reubicar categorías
-- (WP-E05b) evita el ciclo solo en el servicio, bajo `lockCategoryTree`. Una
-- carga por `service_role` (ETL) o un SQL a mano podía dejar un ciclo
-- (A bajo B y B bajo A) o un `path` que no es «path del padre / slug»; con un
-- ciclo, `moveCategorySubtree` no termina (su consulta recursiva usa UNION ALL
-- porque arrastra el `path`, que crece en cada vuelta) y la pantalla de
-- categorías omite el nodo sin avisar. El `CHECK (parent_id <> id)` de 0003 solo
-- cubre el ciclo de un nodo consigo mismo.
--
-- Dos guardas, las dos invariantes de la fila (no lógica de negocio: qué padre
-- elegir o cómo recomponer el subárbol lo sigue decidiendo el servicio):
--
-- 1. `trg_categories_no_cycle` (BEFORE UPDATE OF parent_id, tenant_id): el
--    padre nuevo no puede ser el propio nodo ni un descendiente suyo (se camina
--    hacia arriba desde el padre con UNION, que termina aunque ya hubiera un
--    ciclo en los datos), existe y es del mismo tenant. Solo en UPDATE: un
--    INSERT puede traer a los hijos antes que al padre en la misma sentencia
--    (la FK se comprueba al final de ella) y lo cubre la guarda 2. SECURITY
--    DEFINER y FALLA CERRADO (database.md): ve las categorías de todos los
--    tenants, y un padre que no encuentra o que es de otro tenant se rechaza
--    igual, sin nombrar al otro tenant (la FK compuesta `(parent_id, tenant_id)`
--    ya lo impide; esto es la segunda línea, no la primera).
--    CONCURRENCIA: dos movimientos simultáneos que juntos cerrarían un ciclo
--    (A bajo B en una transacción, B bajo A en otra) no se ven entre sí hasta el
--    COMMIT. Antes de comprobar, el trigger toma un bloqueo de asesoramiento
--    por transacción, por tenant (`pg_advisory_xact_lock`): el segundo espera
--    al COMMIT del primero y, como cada sentencia de una función ve un
--    snapshot nuevo en READ COMMITTED, comprueba contra el árbol ya movido.
--    Entre transacciones de la API ese orden ya lo da `lockCategoryTree` (filas
--    de todo el árbol, y recién después este bloqueo); el del trigger es el que
--    protege a quien carga por fuera de ella (ETL, SQL a mano). Un UPDATE que
--    repite el mismo `parent_id` (el de `moveCategorySubtree` lo escribe en
--    todas las filas del subárbol) sale antes de tomarlo.
--
-- 2. `trg_categories_path_coherent` (AFTER INSERT OR UPDATE OF parent_id, slug,
--    path, tenant_id, CONSTRAINT TRIGGER DEFERRABLE INITIALLY DEFERRED): al
--    COMMIT, `path` es el `slug` si no tiene padre, y `path del padre || '/' ||
--    slug` si lo tiene; y los hijos de la fila siguen cumpliéndolo (cambiar el
--    `path` o el `slug` de un padre sin recomponer a sus hijos se rechaza).
--    Diferido porque `moveCategorySubtree` y las cargas por lotes recomponen un
--    subárbol en varias filas o sentencias, y entre una y otra el árbol no es
--    coherente. Re-lee la fila al ejecutarse (si ya no existe, no hay nada que
--    verificar). Además comprueba, ya con el árbol final, que el padre existe,
--    es del mismo tenant y que la fila no está en un ciclo: lo que el BEFORE
--    no mira (el INSERT, incluido el de varias filas que se cuelgan unas de
--    otras) queda cubierto acá.
--
-- SQLSTATE (excepción deliberada a «un solo código»): el ciclo y el path se rechazan
-- con 23514 (check_violation) y el padre inexistente o ajeno con 23503
-- (foreign_key_violation, constraint categories_parent_id_fkey), el mismo que ya da la
-- FK compuesta, para que quien la maneja no distinga el origen. El BEFORE llega a la
-- API con su código (23514 sale 409 CONFLICT_CHECK_VIOLATION, 23503 sale 409
-- CONFLICT_FOREIGN_KEY); el servicio rechaza antes con 400 VALIDATION_CATEGORY_CYCLE.
-- El constraint trigger DIFERIDO falla en el COMMIT, y un COMMIT fallido llega por
-- Prisma sin SQLSTATE: saldría como 500. No se alcanza por el flujo normal (el servicio
-- calcula el path y rechaza el ciclo antes); es la red de seguridad de lo que no pasa
-- por él, y su mapeo a 409 no se promete.
--
-- Excepciones deliberadas a las reglas de database.md:
--   · `assert_category_path_coherent` devuelve NULL (no falla cerrado) cuando la fila
--     ya no existe al COMMIT: se insertó y se borró en la misma transacción y no hay
--     nada que verificar. Cualquier otra falta de lo que necesita (padre) rechaza.
--   · Las dos funciones son SECURITY DEFINER con `search_path = app, pg_temp` y sin
--     EXECUTE para PUBLIC (solo las llama el motor como trigger).
--   · Un `session_replication_role = replica` (carga masiva del ETL) esquiva las dos
--     guardas: por eso hace falta un chequeo ejecutable sobre los datos reales antes
--     del corte (WP-F02; la consulta es el invariante 259).
--
-- Expand-only: dos funciones y dos triggers, ninguna columna ni dato cambia. La
-- migración se detiene si la base ya tiene un ciclo o un `path` incoherente
-- (hay que repararlos antes de aplicarla; las cargas anteriores no los dejaron:
-- hoy solo existen categorías creadas por el servicio y por el humo).
--
-- Límite conocido (WP-B23): el bloqueo de asesoramiento y los de fila se toman en
-- órdenes distintos según quién llegue. Una carga de varias filas contra otra carga,
-- o contra un movimiento de la API, puede recibir 40P01 (Postgres aborta una de las
-- dos; no corrompe nada). El único interbloqueo que agrega esta migración es entre dos
-- cargas concurrentes con filas solapadas; el contrato para quien carga (filas en
-- `id` ascendente, sin tomar a mano el bloqueo de asesoramiento antes) está en
-- docs/data-model.md §4.19.
-- =====================================================================
SET search_path = app, public;

-- ---------------------------------------------------------------------
-- 0. La base de hoy tiene que cumplir las dos guardas, o no se aplican.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_bad record;
BEGIN
  SELECT c.id, c.path INTO v_bad
    FROM app.categories c
    LEFT JOIN app.categories p ON p.id = c.parent_id
   WHERE (c.parent_id IS NULL AND c.path <> c.slug::text)
      OR (c.parent_id IS NOT NULL
          AND (p.id IS NULL OR p.tenant_id <> c.tenant_id
               OR c.path <> p.path || '/' || c.slug::text))
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'categories tiene un path incoherente (id %, path %): corregilo antes de aplicar 0051',
      v_bad.id, v_bad.path USING ERRCODE = '23514';
  END IF;

  WITH RECURSIVE walk(origin, id, parent_id) AS (
    SELECT c.id, c.id, c.parent_id FROM app.categories c
    UNION
    SELECT w.origin, p.id, p.parent_id
      FROM walk w JOIN app.categories p ON p.id = w.parent_id
  )
  SELECT w.origin INTO v_bad FROM walk w WHERE w.parent_id = w.origin LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'categories tiene un ciclo (pasa por %): corregilo antes de aplicar 0051',
      v_bad.origin USING ERRCODE = '23514';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. Sin ciclos, padre existente y del mismo tenant.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.guard_category_no_cycle() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_parent_tenant uuid;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;
  -- Sin cambio de padre ni de tenant no hay nada que comprobar (y no se
  -- bloquea: el UPDATE del subárbol escribe `parent_id` en cada fila).
  IF NEW.parent_id IS NOT DISTINCT FROM OLD.parent_id
     AND NEW.tenant_id IS NOT DISTINCT FROM OLD.tenant_id THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('app.categories:' || NEW.tenant_id::text, 0));

  -- "No existe" y "es de otro tenant" dan el MISMO rechazo y el mismo mensaje.
  SELECT p.tenant_id INTO v_parent_tenant FROM app.categories p WHERE p.id = NEW.parent_id;
  IF NOT FOUND OR v_parent_tenant <> NEW.tenant_id THEN
    RAISE EXCEPTION 'La categoría padre no existe o no es del mismo tenant'
      USING ERRCODE = '23503', CONSTRAINT = 'categories_parent_id_fkey';
  END IF;

  IF NEW.parent_id = NEW.id OR EXISTS (
    WITH RECURSIVE ancestors(id, parent_id) AS (
      SELECT c.id, c.parent_id FROM app.categories c WHERE c.id = NEW.parent_id
      UNION
      SELECT c.id, c.parent_id FROM app.categories c JOIN ancestors a ON c.id = a.parent_id
    )
    SELECT 1 FROM ancestors WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'Una categoría no puede quedar dentro de sí misma ni de una de sus subcategorías'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app.guard_category_no_cycle() FROM PUBLIC;

CREATE TRIGGER trg_categories_no_cycle
  BEFORE UPDATE OF parent_id, tenant_id ON app.categories
  FOR EACH ROW EXECUTE FUNCTION app.guard_category_no_cycle();

-- ---------------------------------------------------------------------
-- 2. `path` = path del padre / slug, en toda la fila y en sus hijos, al COMMIT.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.assert_category_path_coherent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_cat           app.categories%ROWTYPE;
  v_parent_path   text;
  v_parent_tenant uuid;
BEGIN
  -- La fila tal como está AHORA (el evento se encoló con una versión anterior,
  -- o la fila se borró después).
  SELECT * INTO v_cat FROM app.categories WHERE id = NEW.id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_cat.parent_id IS NULL THEN
    IF v_cat.path <> v_cat.slug::text THEN
      RAISE EXCEPTION 'El path de la categoría % debe ser su slug cuando no tiene padre', v_cat.id
        USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT p.path, p.tenant_id INTO v_parent_path, v_parent_tenant
      FROM app.categories p WHERE p.id = v_cat.parent_id;
    IF NOT FOUND OR v_parent_tenant <> v_cat.tenant_id THEN
      RAISE EXCEPTION 'La categoría padre no existe o no es del mismo tenant'
        USING ERRCODE = '23514';
    END IF;
    -- Ciclo con el árbol final (el BEFORE no mira los INSERT).
    IF EXISTS (
      WITH RECURSIVE ancestors(id, parent_id) AS (
        SELECT c.id, c.parent_id FROM app.categories c WHERE c.id = v_cat.parent_id
        UNION
        SELECT c.id, c.parent_id FROM app.categories c JOIN ancestors a ON c.id = a.parent_id
      )
      SELECT 1 FROM ancestors WHERE id = v_cat.id
    ) THEN
      RAISE EXCEPTION 'Una categoría no puede quedar dentro de sí misma ni de una de sus subcategorías'
        USING ERRCODE = '23514';
    END IF;
    IF v_cat.path <> v_parent_path || '/' || v_cat.slug::text THEN
      RAISE EXCEPTION 'El path de la categoría % debe ser el path del padre más su slug', v_cat.id
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Los hijos siguen siendo coherentes con el path y el slug de esta fila.
  IF EXISTS (
    SELECT 1 FROM app.categories ch
     WHERE ch.parent_id = v_cat.id AND ch.path <> v_cat.path || '/' || ch.slug::text
  ) THEN
    RAISE EXCEPTION 'Hay subcategorías de % cuyo path no sigue al de su padre', v_cat.id
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION app.assert_category_path_coherent() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER trg_categories_path_coherent
  AFTER INSERT OR UPDATE OF parent_id, slug, path, tenant_id ON app.categories
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.assert_category_path_coherent();
