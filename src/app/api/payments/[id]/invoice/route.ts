import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { createApiHandler } from "@/lib/api/api-helpers";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import QRCode from "qrcode";
import { canAccessSchool } from "@/lib/api/tenant-isolation";
import { logger } from "@/lib/utils/logger";
import { getFeeBalance } from "@/lib/finance/online-payments";
import { receiptToken } from "@/lib/finance/receipt-verification";
import { publicBaseUrl } from "@/lib/system/platform";

interface JsPdfWithAutoTable extends jsPDF {
  lastAutoTable: { finalY: number };
}

/**
 * GET /api/payments/[id]/invoice
 * Reçu PDF d'un paiement CONFIRMÉ (validé ou rapproché) : un paiement en
 * attente, annulé ou expiré n'a pas de reçu (409). Montant dû = facturé réel
 * (échéancier en vigueur, bourses déduites, sinon frais). La famille ne voit
 * jamais les notes internes (rapprochement, fournisseur, compte marchand).
 * Le n° est la numérotation continue attribuée en base à la validation
 * (par école et par année scolaire).
 */
const RECEIPT_STATUSES = new Set(["VERIFIED", "RECONCILED"]);
export const GET = createApiHandler(async (request, context) => {
  try {
    const session = context.session;
    const { id } = await context.params;

    const payment = await prisma.payment.findUnique({
      where: { id: id },
      include: {
        emecefInvoice: true,
        student: {
          include: {
            user: {
              select: {
                firstName: true,
                lastName: true,
                phone: true,
                schoolId: true,
              },
            },
            enrollments: {
              where: { status: "ACTIVE" },
              include: {
                class: {
                  include: {
                    classLevel: true,
                    school: true,
                  },
                },
              },
              take: 1,
            },
          },
        },
        fee: {
          include: {
            school: true,
            academicYear: true,
          },
        },
      },
    });

    if (!payment) {
      return NextResponse.json(
        { error: "Paiement non trouvé" },
        { status: 404 }
      );
    }

    const userRole = session.user.role;
    if (userRole === "STUDENT") {
      const studentProfile = await prisma.studentProfile.findUnique({
        where: { userId: session.user.id },
      });
      if (payment.studentId !== studentProfile?.id) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
      }
    } else if (userRole === "PARENT") {
      const parentProfile = await prisma.parentProfile.findUnique({
        where: { userId: session.user.id },
        include: { parentStudents: true },
      });
      const childrenIds = parentProfile?.parentStudents.map((c) => c.studentId) || [];
      if (!childrenIds.includes(payment.studentId)) {
        return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
      }
    } else if (
      !["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"].includes(
        userRole
      )
    ) {
      return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    }
    if (userRole !== "SUPER_ADMIN" && !canAccessSchool(session, payment.fee.schoolId)) {
      return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    }
    // Un remboursement (extourne, montant négatif) n'a pas de reçu de paiement.
    if (payment.deletedAt || !RECEIPT_STATUSES.has(payment.status) || payment.refundOfId) {
      return NextResponse.json(
        { error: "Reçu disponible seulement pour un paiement confirmé.", code: "RECEIPT_NOT_AVAILABLE" },
        { status: 409 }
      );
    }
    const isFamily = userRole === "PARENT" || userRole === "STUDENT";
    const balance = await getFeeBalance(prisma, payment.studentId, payment.feeId);
    const billed = balance?.billed ?? Math.round(Number(payment.fee.amount));

    const doc = new jsPDF();
    const school = payment.fee.school;
    const student = payment.student;
    const enrollment = student.enrollments[0];

    doc.setFontSize(20);
    doc.setFont("helvetica", "bold");
    doc.text(school.name, 105, 20, { align: "center" });

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    if (school.address) {
      doc.text(school.address, 105, 28, { align: "center" });
    }
    if (school.phone) {
      doc.text(`Tél: ${school.phone}`, 105, 34, { align: "center" });
    }
    if (school.email) {
      doc.text(`Email: ${school.email}`, 105, 40, { align: "center" });
    }

    doc.setLineWidth(0.5);
    doc.line(20, 45, 190, 45);

    doc.setFontSize(16);
    doc.setFont("helvetica", "bold");
    doc.text("REÇU DE PAIEMENT", 105, 55, { align: "center" });

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`N° Reçu: ${payment.receiptNumber ?? payment.id.substring(0, 12).toUpperCase()}`, 20, 65);
    doc.text(
      `Date: ${payment.paidAt ? new Date(payment.paidAt).toLocaleDateString("fr-FR") : 'N/A'}`,
      20,
      71
    );
    if (payment.reference) {
      doc.text(`Référence: ${payment.reference}`, 20, 77);
    }

    const base = publicBaseUrl();
    const token = receiptToken(payment.id);
    if (base && token) {
      try {
        const qr = await QRCode.toDataURL(`${base}/verifier-recu/${encodeURIComponent(token)}`, {
          margin: 0,
          width: 256,
          errorCorrectionLevel: "M",
        });
        doc.addImage(qr, "PNG", 166, 48, 22, 22);
        doc.setFontSize(7);
        doc.text("Vérifier", 177, 73, { align: "center" });
        doc.setFontSize(10);
      } catch (qrError) {
        logger.warn("QR du reçu non généré", { paymentId: payment.id, error: qrError instanceof Error ? qrError.message : String(qrError) });
      }
    }

    doc.setFillColor(240, 240, 240);
    doc.rect(20, 85, 170, 35, "F");
    doc.setFont("helvetica", "bold");
    doc.text("INFORMATIONS ÉLÈVE", 25, 92);

    doc.setFont("helvetica", "normal");
    doc.text(
      `Nom: ${student.user.firstName} ${student.user.lastName}`,
      25,
      100
    );
    doc.text(`Matricule: ${student.matricule}`, 25, 106);
    if (enrollment) {
      doc.text(
        `Classe: ${enrollment.class.classLevel.name} - ${enrollment.class.name}`,
        25,
        112
      );
    }

    const tableData = [
      [
        payment.fee.name,
        payment.fee.description || "",
        `${billed.toLocaleString("fr-FR")} FCFA`,
        `${Number(payment.amount).toLocaleString("fr-FR")} FCFA`,
      ],
    ];

    autoTable(doc, {
      startY: 130,
      head: [["Désignation", "Description", "Montant dû", "Montant payé"]],
      body: tableData,
      theme: "grid",
      headStyles: {
        fillColor: [66, 139, 202],
        textColor: 255,
        fontStyle: "bold",
      },
      styles: {
        fontSize: 10,
        cellPadding: 5,
      },
      columnStyles: {
        0: { cellWidth: 50 },
        1: { cellWidth: 60 },
        2: { cellWidth: 30, halign: "right" },
        3: { cellWidth: 30, halign: "right" },
      },
    });

    let finalY = (doc as unknown as JsPdfWithAutoTable).lastAutoTable.finalY + 10;

    doc.setFont("helvetica", "bold");
    doc.text("INFORMATIONS DE PAIEMENT", 20, finalY);

    doc.setFont("helvetica", "normal");
    finalY += 7;

    const paymentMethodLabels: Record<string, string> = {
      CASH: "Espèces",
      MOBILE_MONEY_MTN: "Mobile Money MTN",
      MOBILE_MONEY_MOOV: "Mobile Money Moov",
      BANK_TRANSFER: "Virement bancaire",
      CHECK: "Chèque",
      OTHER: "Autre",
    };

    doc.text(
      `Méthode de paiement: ${paymentMethodLabels[payment.method] || payment.method}`,
      20,
      finalY
    );
    finalY += 6;

    if (payment.receivedBy) {
      doc.text(`Reçu par: ${payment.receivedBy}`, 20, finalY);
      finalY += 6;
    }

    if (payment.notes && !isFamily) {
      doc.text("Notes:", 20, finalY);
      const splitNotes = doc.splitTextToSize(payment.notes, 170);
      doc.text(splitNotes, 20, finalY + 6);
      finalY += 6 + splitNotes.length * 5;
    }

    finalY += 5;
    doc.setFillColor(66, 139, 202);
    doc.rect(120, finalY, 70, 15, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("TOTAL PAYÉ:", 125, finalY + 6);
    doc.text(
      `${Number(payment.amount).toLocaleString("fr-FR")} FCFA`,
      185,
      finalY + 6,
      { align: "right" }
    );

    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    finalY += 25;
    doc.text(
      "Ce reçu fait foi de paiement. À conserver précieusement.",
      105,
      finalY,
      { align: "center" }
    );

    finalY += 15;
    doc.setFont("helvetica", "normal");
    doc.text("Le Comptable", 150, finalY);
    doc.line(140, finalY + 15, 180, finalY + 15);

    // Facture normalisée e-MECeF (DGI) : éléments confirmés, sinon mention « à émettre »
    const normalized = payment.emecefInvoice;
    finalY += 25;
    if (finalY > 245) {
      doc.addPage();
      finalY = 25;
    }
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(10);
    if (normalized?.status === "ISSUED" && normalized.codeMecef) {
      doc.setFont("helvetica", "bold");
      doc.text("FACTURE NORMALISÉE e-MECeF (DGI)", 20, finalY);
      doc.setFont("helvetica", "normal");
      doc.text(`Code MECeF/DGI: ${normalized.codeMecef}`, 20, finalY + 6);
      if (normalized.nim) doc.text(`NIM: ${normalized.nim}`, 20, finalY + 12);
      if (normalized.counters) doc.text(`Compteurs: ${normalized.counters}`, 20, finalY + 18);
      if (normalized.dgiDateTime) doc.text(`Date DGI: ${normalized.dgiDateTime}`, 20, finalY + 24);
      if (normalized.qrCode) {
        try {
          const dgiQr = await QRCode.toDataURL(normalized.qrCode, { margin: 0, width: 256, errorCorrectionLevel: "M" });
          doc.addImage(dgiQr, "PNG", 160, finalY - 4, 28, 28);
        } catch (qrError) {
          logger.warn("QR DGI non généré", { paymentId: payment.id, error: qrError instanceof Error ? qrError.message : String(qrError) });
        }
      }
    } else {
      doc.setFont("helvetica", "italic");
      doc.text("Facture normalisée à émettre", 20, finalY);
    }

    doc.setFontSize(50);
    doc.setTextColor(200, 200, 200);
    doc.setFont("helvetica", "bold");
    doc.text("PAYÉ", 105, 150, {
      align: "center",
      angle: 45,
    });

    const pdfBase64 = doc.output("dataurlstring");

    return NextResponse.json({
      success: true,
      pdf: pdfBase64,
      filename: `facture_${payment.id.substring(0, 8)}_${student.matricule}.pdf`,
    });
  } catch (error) {
    logger.error(" generating invoice:", error as Error);
    return NextResponse.json(
      { error: "Erreur lors de la génération de la facture" },
      { status: 500 }
    );
  }
});
