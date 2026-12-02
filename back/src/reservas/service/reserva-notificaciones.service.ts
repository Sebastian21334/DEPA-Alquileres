import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  NotFoundException,
} from '@nestjs/common';
import { Reserva } from '../entity/reserva.entity';
import { RESERVA_REPOSITORY } from '../repository/reserva.repository.interface';
import type { IReservaRepository } from '../repository/reserva.repository.interface';
import { MAIL_SERVICE } from '../../mail/mail.interface';
import type { DestinoAvisoReserva, IMailReservas, TemaAvisoReserva } from '../../mail/mail.interface';
import { conversionContratada, nombreInquilinoReserva, normalizarFechaReserva } from './reservas.utils';
import { AnunciantesService } from '../../anunciantes/service/anunciantes.service';
import { PublicacionesService } from '../../publicaciones/service/publicaciones.service';
import { CatalogosService } from '../../catalogos/service/catalogos.service';
import { UsuariosService } from '../../usuarios/service/usuarios.service';

import { diasInclusivos } from '../../common/utils/fechas';

@Injectable()
export class ReservaNotificacionesService {
  private readonly logger = new Logger(ReservaNotificacionesService.name);
  constructor(@Inject(RESERVA_REPOSITORY) private readonly reservaRepository: IReservaRepository, @Inject(MAIL_SERVICE) private readonly mailService: IMailReservas, private readonly anunciantesService: AnunciantesService, private readonly publicacionesService: PublicacionesService, private readonly catalogos: CatalogosService, private readonly usuariosService: UsuariosService) {}

  /** El tema decide a qué pantalla lleva el botón del correo de cada destinatario. */
  async avisarCambio(reserva: Reserva, destinos: readonly DestinoAvisoReserva[], asunto: string, mensaje: string, tema: TemaAvisoReserva, excluirUsuario?: number): Promise<boolean> {
    const participantes = { inquilino: reserva.usuario, anunciante: reserva.publicacion?.anunciante?.usuario };
    const enviados = await Promise.all(destinos.map(async (destino) => {
      try {
        let usuario = destino === 'admin' ? null : participantes[destino];
        // Las vistas de reservas ocultan el contacto del huésped. Su correo se
        // consulta internamente para enviarle avisos, sin volver a exponerlo en la API.
        if (destino === 'inquilino' && !usuario?.email)
          usuario = (await this.reservaRepository.buscarPorId(reserva.id))?.usuario;
        let correos = destino === 'admin' ? await this.usuariosService.emailsAdministradores()
          : usuario?.email && !usuario.fecha_baja && usuario.id !== excluirUsuario ? [usuario.email] : [];
        // Si el anunciante también administra, recibe una sola copia para esta reserva.
        const correoAnunciante = participantes.anunciante?.fecha_baja ? null : participantes.anunciante?.email;
        if (destino === 'admin' && tema === 'liquidacion' && correoAnunciante)
          correos = correos.filter(email => email.toLowerCase() !== correoAnunciante.toLowerCase());
        const unicos = [...new Map(correos.map(email => [email.trim().toLowerCase(), email.trim()])).values()];
        const resultados = await Promise.allSettled(
          unicos.map((email) => this.mailService.enviarAvisoReserva(email, reserva.id, asunto, mensaje, destino, tema)),
        );
        const completo = resultados.every((resultado) => resultado.status === 'fulfilled');
        if (!completo)
          this.logger.warn(`No se pudieron entregar todos los avisos a ${destino} para la reserva ${reserva.id}: ${asunto}`);
        return resultados.length > 0 && completo;
      } catch {
        this.logger.warn(`No se pudo preparar el aviso a ${destino} para la reserva ${reserva.id}: ${asunto}`);
        return false;
      }
    }));
    return enviados.every(Boolean);
  }

  async avisarPagoNoAprobado(id: number): Promise<void> {
    try {
      const reserva = await this.reservaRepository.buscarPorId(id);
      if (reserva && !reserva.cancelada && reserva.estado_pago === this.catalogos.codigoEstado('PAGO_RESERVA', 'PENDIENTE'))
        await this.avisarCambio(reserva, ['inquilino'], 'Pago no aprobado', 'Mercado Pago no aprobó el intento. Consultá en DEPA si podés volver a pagar esta reserva.', 'reserva');
    } catch {
      this.logger.warn(`No se pudo preparar el aviso de pago no aprobado para la reserva ${id}`);
    }
  }

  async enviarReprogramacion(idCambio: number, idReserva: number): Promise<boolean> {
    try {
      return await this.reservaRepository.conTransaccion(async (reservas) => {
        // Serializa reintentos del mismo aviso sin bloquear reserva ni calendario.
        const cambio = await reservas.buscarReprogramacion(idCambio, idReserva);
        if (!cambio)
          throw new NotFoundException('Reprogramación no encontrada');
        if (cambio.notificada_en) return true;
        if (!cambio.destinatario) return false;
        await this.mailService.enviarReprogramacionReserva(
          cambio.destinatario,
          cambio.detalle,
        );
        await reservas.marcarReprogramacionNotificada(cambio.id);
        return true;
      });
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(
        `Quedó pendiente el aviso de reprogramación ${idCambio}`,
        error,
      );
      return false;
    }
  }

  async enviarConfirmacion(reserva: Reserva): Promise<void> {
    if (reserva.email_confirmacion_inquilino_enviado && reserva.email_nueva_reserva_anunciante_enviado) return;
    const huboErrores = await this.reservaRepository.conTransaccion(async (reservas) => {
      const actual = await reservas.buscarParaNotificarConfirmacion(reserva.id);
      if (!actual || (actual.cancelada || actual.estado_pago !== this.catalogos.codigoEstado('PAGO_RESERVA', 'APROBADO'))) return false;
      return this.enviarConfirmacionesPendientes(actual, reservas);
    });
    if (huboErrores) {
      throw new ServiceUnavailableException(
        'El pago fue aprobado, pero quedó una notificación por correo pendiente',
      );
    }
  }

  private async enviarConfirmacionesPendientes(reserva: Reserva, reservas: IReservaRepository): Promise<boolean> {
    if (reserva.email_confirmacion_inquilino_enviado && reserva.email_nueva_reserva_anunciante_enviado) return false;
    const titulo = reserva.publicacion?.titulo ?? 'Alojamiento';
    // PostgreSQL/TypeORM entrega las columnas `date` como strings aunque la
    // entidad las declare Date. Normalizarlas evita que falle el armado del
    // correo después de que el pago ya quedó aprobado.
    const inicio = normalizarFechaReserva(reserva.fecha_inicio);
    const fin = reserva.fecha_fin
      ? normalizarFechaReserva(reserva.fecha_fin)
      : inicio;
    const cantidadDias = diasInclusivos(inicio, fin);
    const nombreInquilino = nombreInquilinoReserva(reserva);
    const contactoAnunciante = this.anunciantesService.datosContacto(
      reserva.publicacion?.anunciante,
    );
    const emailAnunciante = contactoAnunciante.email;
    const nombreAnunciante = contactoAnunciante.nombre || 'Anfitrión';
    const direccion = this.publicacionesService.direccionCompleta(reserva.publicacion);
    const datosComunes = {
      conversion: conversionContratada(reserva),
      idReserva: reserva.id,
      titulo,
      direccion,
      fechaInicio: inicio,
      fechaFin: fin,
      cantidadDias,
      monto: Number(reserva.monto_pago),
      moneda:
        reserva.moneda_contratada ??
        reserva.publicacion?.tipoMoneda?.nombre ??
        'ARS',
    };
    const notificaciones = [
      ...(reserva.usuario_email && !reserva.email_confirmacion_inquilino_enviado
        ? [
            {
              tipo: 'inquilino' as const,
              enviar: () =>
                this.mailService.enviarReservaConfirmada(
                  reserva.usuario_email!,
                  {
                    ...datosComunes,
                    nombreDestinatario: nombreInquilino || 'Huésped',
                    nombreContraparte: nombreAnunciante,
                    emailContraparte: emailAnunciante,
                    telefonoContraparte: contactoAnunciante.telefono,
                  },
                ),
            },
          ]
        : []),
      ...(emailAnunciante && !reserva.email_nueva_reserva_anunciante_enviado
        ? [
            {
              tipo: 'anunciante' as const,
              enviar: () =>
                this.mailService.enviarNuevaReserva(emailAnunciante, {
                  ...datosComunes,
                  nombreDestinatario: nombreAnunciante,
                  nombreContraparte: nombreInquilino || 'Huésped',
                }),
            },
          ]
        : []),
    ];
    const resultados = await Promise.allSettled(
      notificaciones.map((notificacion) => notificacion.enviar()),
    );
    let huboCambios = false;
    let huboErrores = false;
    resultados.forEach((resultado, indice) => {
      if (resultado.status === 'rejected') {
        huboErrores = true;
        this.logger.error(
          `No se pudo enviar la notificación de la reserva ${reserva.id} al ${notificaciones[indice].tipo}`,
        );
        return;
      }
      huboCambios = true;
      if (notificaciones[indice].tipo === 'inquilino')
        reserva.email_confirmacion_inquilino_enviado = true;
      else
        reserva.email_nueva_reserva_anunciante_enviado = true;
    });
    if (huboCambios)
      await reservas.registrarNotificaciones(reserva.id, {
        ...(reserva.email_confirmacion_inquilino_enviado
          ? { email_confirmacion_inquilino_enviado: true }
          : {}),
        ...(reserva.email_nueva_reserva_anunciante_enviado
          ? { email_nueva_reserva_anunciante_enviado: true }
          : {}),
      });
    return huboErrores;
  }
}
