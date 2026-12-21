import { Document, Page, View, Text, StyleSheet } from "@react-pdf/renderer";

// "Recibo de pagamento" handed to a teacher — a plain, undesigned draft for
// now (per request): just the data, split into the three categories a
// teacher's students fall into (Individual/Grupo/Contrato especial), each
// with its own aulas/horas/valor table, plus a grand total at the bottom.
// A real design comes later; this exists to check the numbers/layout first.

const styles = StyleSheet.create({
  page: { fontSize: 10, fontFamily: "Helvetica", color: "#000", padding: 32 },
  title: { fontSize: 14, fontFamily: "Helvetica-Bold" },
  subtitle: { fontSize: 10, marginTop: 2 },
  generatedAt: { fontSize: 8, color: "#444", marginTop: 4 },
  rule: { borderBottomWidth: 1, borderBottomColor: "#000", marginTop: 10, marginBottom: 14 },

  sectionTitle: { fontSize: 11, fontFamily: "Helvetica-Bold", marginBottom: 6 },
  section: { marginBottom: 16 },

  table: { borderWidth: 1, borderColor: "#000" },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#000" },
  trLast: { flexDirection: "row" },
  thRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#000" },
  th: { padding: 5, fontSize: 9, fontFamily: "Helvetica-Bold" },
  td: { padding: 5, fontSize: 9 },
  tdRight: { padding: 5, fontSize: 9, textAlign: "right" },
  empty: { padding: 8, fontSize: 9, textAlign: "center" },

  totalRow: { flexDirection: "row", borderTopWidth: 2, borderTopColor: "#000", marginTop: 10 },
  totalLabel: { padding: 6, fontSize: 11, fontFamily: "Helvetica-Bold" },
  totalValue: { padding: 6, fontSize: 11, fontFamily: "Helvetica-Bold", textAlign: "right" },
});

function brl(n: number): string {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export type TeacherPaymentRow = {
  studentName: string;
  classes: number;
  hours: number;
  amount: number;
};

function sectionTotal(rows: TeacherPaymentRow[]): number {
  return rows.reduce((sum, r) => sum + r.amount, 0);
}

function PaymentTable({ rows, emptyLabel }: { rows: TeacherPaymentRow[]; emptyLabel: string }) {
  return (
    <View style={styles.table}>
      <View style={styles.thRow}>
        <Text style={[styles.th, { width: "46%" }]}>Aluno</Text>
        <Text style={[styles.th, { width: "16%", textAlign: "right" }]}>Aulas</Text>
        <Text style={[styles.th, { width: "16%", textAlign: "right" }]}>Horas</Text>
        <Text style={[styles.th, { width: "22%", textAlign: "right" }]}>Valor</Text>
      </View>
      {rows.length === 0 ? (
        <Text style={styles.empty}>{emptyLabel}</Text>
      ) : (
        rows.map((r, i) => (
          <View key={i} style={i === rows.length - 1 ? styles.trLast : styles.tr}>
            <Text style={[styles.td, { width: "46%" }]}>{r.studentName}</Text>
            <Text style={[styles.tdRight, { width: "16%" }]}>{r.classes}</Text>
            <Text style={[styles.tdRight, { width: "16%" }]}>{r.hours.toFixed(1)}h</Text>
            <Text style={[styles.tdRight, { width: "22%" }]}>{brl(r.amount)}</Text>
          </View>
        ))
      )}
    </View>
  );
}

export function TeacherPaymentDocument({
  teacherName,
  monthLabel,
  generatedAt,
  individual,
  group,
  special,
}: {
  teacherName: string;
  monthLabel: string;
  generatedAt: string;
  individual: TeacherPaymentRow[];
  group: TeacherPaymentRow[];
  special: TeacherPaymentRow[];
}) {
  const total = sectionTotal(individual) + sectionTotal(group) + sectionTotal(special);

  return (
    <Document title={`Pagamento — ${teacherName} — ${monthLabel}`}>
      <Page size="A4" style={styles.page}>
        <Text style={styles.title}>Pagamento de professor</Text>
        <Text style={styles.subtitle}>
          {teacherName} — {monthLabel}
        </Text>
        <Text style={styles.generatedAt}>Gerado em {generatedAt}</Text>
        <View style={styles.rule} />

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Alunos individuais</Text>
          <PaymentTable rows={individual} emptyLabel="Nenhum aluno individual." />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Alunos em grupo</Text>
          <PaymentTable rows={group} emptyLabel="Nenhum aluno em grupo." />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Contratos especiais</Text>
          <PaymentTable rows={special} emptyLabel="Nenhum contrato especial." />
        </View>

        <View style={styles.totalRow}>
          <Text style={[styles.totalLabel, { width: "78%" }]}>Total</Text>
          <Text style={[styles.totalValue, { width: "22%" }]}>{brl(total)}</Text>
        </View>
      </Page>
    </Document>
  );
}
