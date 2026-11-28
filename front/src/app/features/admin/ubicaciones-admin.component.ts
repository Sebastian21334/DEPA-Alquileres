import { isPlatformBrowser } from '@angular/common';
import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, Injector, PLATFORM_ID, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { LucideMapPin, LucidePencil, LucidePlus, LucideTrash2, LucideX } from '@lucide/angular';
import { finalize, type Observable, type Subscription } from 'rxjs';
import { ToastService } from '../../core/services/toast.service';
import { AdminCatalogItem, AdminCity, AdminProvince, AdminService } from './admin.service';

type NivelUbicacion = 'provincia' | 'ciudad';

const ordenar = <T extends AdminCatalogItem>(items: T[]) => [...items].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

/** Alta, edición y baja de provincias y ciudades; las que están en uso no se eliminan. */
@Component({
  selector: 'app-ubicaciones-admin',
  standalone: true,
  imports: [FormsModule, LucideMapPin, LucidePencil, LucidePlus, LucideTrash2, LucideX],
  templateUrl: './ubicaciones-admin.component.html',
  styleUrl: './ubicaciones-admin.component.scss',
})
export class UbicacionesAdminComponent {
  private readonly api = inject(AdminService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private consultaCiudades?: Subscription;
  readonly cargando = signal(false);
  protected readonly guardando = signal(false);
  protected readonly error = signal('');
  protected readonly provincias = signal<AdminProvince[]>([]);
  protected readonly ciudades = signal<AdminCity[]>([]);
  protected readonly provinciaElegida = signal<number | null>(null);
  protected readonly nombreProvincia = computed(() => this.provincias().find(({ id }) => id === this.provinciaElegida())?.nombre ?? '');
  protected readonly seleccion = signal<{ nivel: NivelUbicacion; item?: AdminCatalogItem; eliminar: boolean } | null>(null);
  protected nombre = '';

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) this.cargar();
  }

  cargar(): void {
    if (this.cargando() || this.guardando()) return;
    this.cargando.set(true);
    this.api.listarProvincias().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.cargando.set(false)),
    ).subscribe({
      next: (provincias) => this.provincias.set(ordenar(provincias)),
      error: (e: Error) => this.toast.mostrar(e.message, 'error'),
    });
    const provincia = this.provinciaElegida();
    if (provincia !== null) this.elegirProvincia(provincia);
  }

  protected elegirProvincia(id: number): void {
    if (this.provinciaElegida() !== id) this.ciudades.set([]);
    this.provinciaElegida.set(id);
    this.consultaCiudades?.unsubscribe();
    this.consultaCiudades = this.api.listarCiudades(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (ciudades) => this.ciudades.set(ordenar(ciudades)),
      error: (e: Error) => this.toast.mostrar(e.message, 'error'),
    });
  }

  protected abrir(nivel: NivelUbicacion, item?: AdminCatalogItem, eliminar = false): void {
    this.seleccion.set({ nivel, item, eliminar });
    this.nombre = item?.nombre ?? '';
    this.error.set('');
    afterNextRender(() => this.dialogo().nativeElement.showModal(), { injector: this.injector });
  }

  protected cerrar(event?: Event): void {
    event?.preventDefault();
    if (this.guardando()) return;
    this.dialogo().nativeElement.close();
    this.seleccion.set(null);
  }

  protected confirmar(): void {
    const seleccion = this.seleccion();
    if (!seleccion || this.guardando()) return;
    const { nivel, item, eliminar } = seleccion;
    const nombre = this.nombre.trim();
    const idProvincia = this.provinciaElegida();
    let solicitud: Observable<AdminCatalogItem | void>;
    if (item && eliminar) solicitud = nivel === 'provincia' ? this.api.eliminarProvincia(item.id) : this.api.eliminarCiudad(item.id);
    else if (!nombre) return;
    else if (item) solicitud = nivel === 'provincia' ? this.api.modificarProvincia(item.id, nombre) : this.api.modificarCiudad(item.id, nombre);
    else if (nivel === 'provincia') solicitud = this.api.crearProvincia(nombre);
    else if (idProvincia !== null) solicitud = this.api.crearCiudad(nombre, idProvincia);
    else return;
    this.guardando.set(true);
    this.error.set('');
    solicitud.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.guardando.set(false))).subscribe({
      next: (guardado) => {
        const actualizar = (items: AdminCatalogItem[]) => ordenar([...items.filter(({ id }) => id !== item?.id), ...(guardado ? [guardado] : [])]);
        if (nivel === 'provincia') this.provincias.update(actualizar);
        else this.ciudades.update(actualizar);
        if (nivel === 'provincia' && eliminar && item?.id === idProvincia) {
          this.provinciaElegida.set(null);
          this.ciudades.set([]);
        }
        this.dialogo().nativeElement.close();
        this.seleccion.set(null);
        this.toast.mostrar(eliminar ? 'Ubicación eliminada.' : item ? 'Cambios guardados.' : 'Ubicación agregada.', 'exito');
      },
      error: (e: Error) => this.error.set(e.message || 'No pudimos completar la operación. Volvé a intentar.'),
    });
  }
}
