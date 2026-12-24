// Crea el acceso; si ya existía uno con ese correo sin ligar, lo reutiliza
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function crearOEncontrar(admin: any, email: string): Promise<{ id: string } | { error: string }> {
  const azar = crypto.randomUUID() + crypto.randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password: azar, email_confirm: true });
  if (!error) return { id: data.user.id };
  for (let page = 1; page < 50; page++) {
    const { data: l } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const hallado = l?.users?.find((x: { email?: string }) => x.email?.toLowerCase() === email);
    if (hallado) return { id: hallado.id };
    if (!l?.users?.length || l.users.length < 200) break;
  }
  return { error: error.message };
}
