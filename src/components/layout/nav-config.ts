import type { Role } from "@prisma/client";
import {
  LayoutDashboard,
  Users,
  GraduationCap,
  CalendarDays,
  Wallet,
  ShieldCheck,
  Settings,
  BookOpenCheck,
  LineChart,
  History,
  Library,
  ScrollText,
  Handshake,
  AlertTriangle,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
};

export const navByRole: Record<Role, NavItem[]> = {
  ADMIN: [
    { label: "Alertas", href: "/admin/alerts", icon: AlertTriangle },
    { label: "Dashboard", href: "/admin", icon: LayoutDashboard },
    { label: "Financeiro", href: "/admin/financial", icon: Wallet },
    { label: "Alunos", href: "/admin/students", icon: GraduationCap },
    { label: "Professores", href: "/admin/teachers", icon: Users },
    { label: "Afiliados", href: "/admin/affiliates", icon: Handshake },
    { label: "Agenda", href: "/admin/agenda", icon: CalendarDays },
    { label: "Cursos & Planos", href: "/admin/catalog", icon: Library },
    { label: "Usuários & Permissões", href: "/admin/users", icon: ShieldCheck },
    { label: "Auditoria", href: "/admin/audit", icon: ScrollText },
    { label: "Configurações", href: "/admin/settings", icon: Settings },
  ],
  COORDINATOR: [
    { label: "Alertas", href: "/coordinator/alerts", icon: AlertTriangle },
    { label: "Dashboard", href: "/coordinator", icon: LayoutDashboard },
    { label: "Alunos", href: "/coordinator/students", icon: GraduationCap },
    { label: "Professores", href: "/coordinator/teachers", icon: Users },
    { label: "Agenda", href: "/coordinator/agenda", icon: CalendarDays },
    { label: "Configurações", href: "/coordinator/settings", icon: Settings },
  ],
  TEACHER: [
    { label: "Dashboard", href: "/teacher", icon: LayoutDashboard },
    { label: "Meus Alunos", href: "/teacher/students", icon: GraduationCap },
    { label: "Agenda", href: "/teacher/agenda", icon: CalendarDays },
    { label: "Cursos", href: "/teacher/catalog", icon: Library },
    { label: "Configurações", href: "/teacher/settings", icon: Settings },
  ],
  STUDENT: [
    { label: "Dados gerais", href: "/student", icon: LayoutDashboard },
    { label: "Meu Progresso", href: "/student/progress", icon: LineChart },
    { label: "Histórico de Aulas", href: "/student/history", icon: History },
    { label: "Materiais", href: "/student/materials", icon: BookOpenCheck },
    { label: "Configurações", href: "/student/settings", icon: Settings },
  ],
  // Afiliados have no portal login — nothing to navigate to.
  AFFILIATE: [],
};

export const roleLabel: Record<Role, string> = {
  ADMIN: "Administrador",
  COORDINATOR: "Coordenador",
  TEACHER: "Professor",
  STUDENT: "Aluno",
  AFFILIATE: "Afiliado",
};
