-- MERCADO NICOLEÑO · Esquema de referencia
-- IMPORTANTE: este archivo documenta el esquema; NO volver a ejecutarlo sobre una base existente.
-- El proyecto activo ya tiene tablas y datos. Para cambios futuros, usar migraciones ALTER TABLE aditivas.
-- Cada local/sucursal se representa como una fila de comercios con el mismo owner_id (no existe tabla sucursales).

create table categorias (id serial primary key, nombre text unique not null);

create table perfiles (id uuid primary key references auth.users on delete cascade,
  rol text not null default 'comerciante' check (rol in ('comerciante','admin')));

create table comercios (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users on delete cascade,
  nombre text not null check (char_length(nombre) between 3 and 80),
  responsable text not null,
  categoria text not null,
  tipo text not null check (tipo in ('producto','servicio')),
  direccion text not null,
  whatsapp text not null check (whatsapp ~ '^[0-9]{10,13}$'),
  email text not null,
  descripcion text not null check (char_length(descripcion) >= 20),
  horarios text, foto_url text, lat double precision, lng double precision,
  instagram text, facebook text,
  estado text not null default 'pendiente' check (estado in ('pendiente','aprobado','suspendido','rechazado')),
  destacado boolean not null default false,
  marcado boolean not null default false,
  creado timestamptz default now()
);
create unique index comercios_nombre_uq on comercios (lower(nombre));
create unique index comercios_wa_uq on comercios (whatsapp);

create table publicaciones (
  id bigint generated always as identity primary key,
  comercio_id bigint not null references comercios on delete cascade,
  nombre text not null check (char_length(nombre) >= 3),
  descripcion text, precio numeric not null check (precio > 0),
  categoria text, disponible boolean default true, promo boolean default false,
  marcado boolean not null default false,
  creado timestamptz default now(),
  foto_url text,
  en_promocion boolean default false,
  tipo text default 'Producto'
);

create or replace function es_admin() returns boolean language sql security definer set search_path = public as
$$ select exists (select 1 from perfiles where id = auth.uid() and rol = 'admin') $$;

-- Un comerciante no puede cambiar estado, destacado ni dueño de su comercio
create or replace function proteger_campos() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then
    new.estado := old.estado; new.destacado := old.destacado; new.owner_id := old.owner_id;
  end if; return new;
end $$;
create trigger t_proteger before update on comercios for each row execute function proteger_campos();

alter table categorias enable row level security;
alter table perfiles enable row level security;
alter table comercios enable row level security;
alter table publicaciones enable row level security;

create policy "ver categorias" on categorias for select using (true);
create policy "admin categorias" on categorias for all using (es_admin()) with check (es_admin());
create policy "ver mi perfil" on perfiles for select using (id = auth.uid() or es_admin());

create policy "ver comercios" on comercios for select using (estado = 'aprobado' or owner_id = auth.uid() or es_admin());
create policy "registrar comercio" on comercios for insert with check (owner_id = auth.uid() and estado = 'pendiente' and destacado = false);
create policy "editar mi comercio" on comercios for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "admin comercios" on comercios for all using (es_admin()) with check (es_admin());

create policy "ver publicaciones" on publicaciones for select using (
  exists (select 1 from comercios c where c.id = comercio_id and (c.estado = 'aprobado' or c.owner_id = auth.uid())) or es_admin());
create policy "gestionar mis publicaciones" on publicaciones for all
  using (exists (select 1 from comercios c where c.id = comercio_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from comercios c where c.id = comercio_id and c.owner_id = auth.uid()));
create policy "admin publicaciones" on publicaciones for all using (es_admin()) with check (es_admin());

insert into categorias (nombre) values ('Alimentos'),('Ropa'),('Hogar'),('Tecnología'),('Salud y belleza'),('Servicios'),('Gastronomía');

-- Fotos (bucket público de lectura; cada usuario sube solo a su carpeta)
insert into storage.buckets (id, name, public) values ('fotos','fotos',true) on conflict do nothing;
create policy "fotos lectura" on storage.objects for select using (bucket_id = 'fotos');
create policy "fotos subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Para ser administrador: registrate/ingresá una vez en la app y ejecutá (con tu correo):
-- insert into perfiles (id, rol) select id, 'admin' from auth.users where email = 'TU-CORREO@ejemplo.com';
